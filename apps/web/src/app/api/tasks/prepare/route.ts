import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { sanitizeUserTranslationNotes } from "@mod-l10n/core";
import {
  getDb,
  modVersions,
  translationArtifacts,
  translationTasks,
} from "@mod-l10n/db";
import {
  ACTIVE_TASK_STATUSES,
  ERROR_CODES,
  getEnv,
  prepareTaskRequestSchema,
  type ModLoader,
  type PrepareTaskResponse,
  type TaskStatus,
} from "@mod-l10n/shared";
import { buildTmpModKey, getR2Storage } from "@mod-l10n/storage";
import { getCurrentUserWithRole } from "@/lib/admin";
import { ensureArtifactPackDownloadUrl } from "@/lib/data";
import { markUploadedAndEnqueueParse } from "@/lib/enqueue-parse";

export async function POST(request: Request) {
  const env = getEnv();
  const currentUser = await getCurrentUserWithRole();
  const userId = currentUser?.id ?? null;

  if (currentUser?.banned) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.USER_BANNED,
        message: currentUser.banReason
          ? `你的账号已被限制提交任务：${currentUser.banReason}`
          : "你的账号已被管理员限制提交翻译任务",
      },
      { status: 403 },
    );
  }

  if (!userId && !env.ALLOW_ANONYMOUS_UPLOAD) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.UNAUTHORIZED,
        message: "请先通过 MCJPG 通行证登录后再提交翻译任务",
      },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { errorCode: ERROR_CODES.INVALID_ARCHIVE, message: "请求体必须为合法 JSON" },
      { status: 400 },
    );
  }

  const parsed = prepareTaskRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.INVALID_ARCHIVE,
        message: parsed.error.issues[0]?.message ?? "参数校验失败",
      },
      { status: 400 },
    );
  }

  const { fileName, fileSize, sha256, targetLang, userNotes } = parsed.data;

  // Validate & sanitize user-provided AI translation guidance notes against prompt injection
  const notesCheck = sanitizeUserTranslationNotes(userNotes);
  if (!notesCheck.ok) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.INVALID_USER_NOTES,
        message: notesCheck.reason ?? "补充翻译说明包含不允许的内容",
      },
      { status: 400 },
    );
  }
  const sanitizedUserPrompt = notesCheck.sanitized;

  const maxBytes = env.MAX_UPLOAD_SIZE_MB * 1024 * 1024;
  if (fileSize > maxBytes) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.FILE_TOO_LARGE,
        message: `单个模组文件不能超过 ${env.MAX_UPLOAD_SIZE_MB} MB`,
      },
      { status: 413 },
    );
  }

  const db = getDb();

  // Layer 1 Dedup: Check if exact SHA-256 already has a completed translation artifact
  const [existingArtifact] = await db
    .select({
      modVersionId: modVersions.id,
      displayName: modVersions.displayName,
      modVersion: modVersions.modVersion,
      mcVersion: modVersions.mcVersion,
      loader: modVersions.loader,
      artifactId: translationArtifacts.id,
    })
    .from(modVersions)
    .innerJoin(
      translationArtifacts,
      and(
        eq(translationArtifacts.modVersionId, modVersions.id),
        eq(translationArtifacts.targetLang, targetLang),
      ),
    )
    .where(eq(modVersions.sourceSha256, sha256))
    .limit(1);

  if (existingArtifact) {
    const taskId = randomUUID();
    await db.insert(translationTasks).values({
      id: taskId,
      userId,
      fileName,
      fileSize,
      uploadSha256: sha256,
      targetLang,
      modVersionId: existingArtifact.modVersionId,
      artifactId: existingArtifact.artifactId,
      status: "reused_artifact",
      mode: "fast",
    });

    const { downloadUrl } = await ensureArtifactPackDownloadUrl(existingArtifact.artifactId);

    const response: PrepareTaskResponse = {
      outcome: "instant_reuse",
      taskId,
      artifactId: existingArtifact.artifactId,
      downloadUrl,
      modName: existingArtifact.displayName,
      modVersion: existingArtifact.modVersion,
      mcVersion: existingArtifact.mcVersion,
      loader: existingArtifact.loader as ModLoader,
    };
    return NextResponse.json(response);
  }

  // Concurrency Dedup: Check if another in-flight task for the same SHA-256 + targetLang exists
  const [inflight] = await db
    .select({
      id: translationTasks.id,
      status: translationTasks.status,
      tmpR2Key: translationTasks.tmpR2Key,
    })
    .from(translationTasks)
    .where(
      and(
        eq(translationTasks.uploadSha256, sha256),
        eq(translationTasks.targetLang, targetLang),
        inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]),
      ),
    )
    .limit(1);

  if (inflight) {
    // If an earlier attempt stalled in `awaiting_upload`, never redirect blindly to a stuck task:
    // either finalize it if the file already reached R2, or re-issue a fresh presigned URL so the user can upload it now.
    if (inflight.status === "awaiting_upload") {
      const storage = getR2Storage();
      const tmpKey = inflight.tmpR2Key ?? buildTmpModKey(inflight.id);

      const alreadyUploaded = await storage
        .objectExists(tmpKey)
        .then((r) => r.exists)
        .catch(() => false);

      if (alreadyUploaded) {
        await markUploadedAndEnqueueParse(inflight.id);
        return NextResponse.json({
          outcome: "joined_existing",
          taskId: inflight.id,
          status: "queued_parse",
        } satisfies PrepareTaskResponse);
      }

      const { url: uploadUrl, expiresInSeconds } = await storage.createPresignedUploadUrl({
        key: tmpKey,
      });

      await db
        .update(translationTasks)
        .set({
          tmpR2Key: tmpKey,
          fileName,
          fileSize,
          userPrompt: sanitizedUserPrompt,
          updatedAt: new Date(),
        })
        .where(eq(translationTasks.id, inflight.id));

      return NextResponse.json({
        outcome: "upload_required",
        taskId: inflight.id,
        uploadUrl,
        tmpR2Key: tmpKey,
        expiresInSeconds,
      } satisfies PrepareTaskResponse);
    }

    const response: PrepareTaskResponse = {
      outcome: "joined_existing",
      taskId: inflight.id,
      status: inflight.status as TaskStatus,
    };
    return NextResponse.json(response);
  }

  // Per-user quotas (active concurrent tasks & daily new task limit)
  if (userId) {
    const [activeCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.userId, userId),
          inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]),
        ),
      );

    if ((activeCountRow?.count ?? 0) >= env.USER_MAX_CONCURRENT_TASKS) {
      return NextResponse.json(
        {
          errorCode: ERROR_CODES.CONCURRENT_LIMIT_EXCEEDED,
          message: `同时进行中的任务上限为 ${env.USER_MAX_CONCURRENT_TASKS} 个，请等待现有任务完成后再提交`,
        },
        { status: 429 },
      );
    }

    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
    const [dailyCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.userId, userId),
          gte(translationTasks.createdAt, dayAgo),
        ),
      );

    if ((dailyCountRow?.count ?? 0) >= env.USER_DAILY_TASK_LIMIT) {
      return NextResponse.json(
        {
          errorCode: ERROR_CODES.QUOTA_EXCEEDED,
          message: `今日新建翻译任务已达上限（${env.USER_DAILY_TASK_LIMIT} 次），请明日再试`,
        },
        { status: 429 },
      );
    }
  }

  const taskId = randomUUID();
  const tmpR2Key = buildTmpModKey(taskId);
  const storage = getR2Storage();

  const { url: uploadUrl, expiresInSeconds } = await storage.createPresignedUploadUrl({
    key: tmpR2Key,
    contentLength: fileSize,
  });

  try {
    await db.insert(translationTasks).values({
      id: taskId,
      userId,
      fileName,
      fileSize,
      uploadSha256: sha256,
      tmpR2Key,
      targetLang,
      userPrompt: sanitizedUserPrompt,
      status: "awaiting_upload",
      mode: "fast",
    });
  } catch (err) {
    // Handle race condition hitting translation_tasks_active_sha256_uidx
    const [raced] = await db
      .select({ id: translationTasks.id, status: translationTasks.status })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.uploadSha256, sha256),
          eq(translationTasks.targetLang, targetLang),
          inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]),
        ),
      )
      .limit(1);
    if (raced) {
      return NextResponse.json({
        outcome: "joined_existing",
        taskId: raced.id,
        status: raced.status as TaskStatus,
      } satisfies PrepareTaskResponse);
    }
    throw err;
  }

  const response: PrepareTaskResponse = {
    outcome: "upload_required",
    taskId,
    uploadUrl,
    tmpR2Key,
    expiresInSeconds,
  };
  return NextResponse.json(response, { status: 201 });
}
