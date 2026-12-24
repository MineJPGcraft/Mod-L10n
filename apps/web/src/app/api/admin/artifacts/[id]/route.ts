import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { sanitizeUserTranslationNotes } from "@mod-l10n/core";
import {
  getDb,
  modVersions,
  translationArtifacts,
  translationTasks,
} from "@mod-l10n/db";
import { ACTIVE_TASK_STATUSES, QUEUE_NAMES } from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { requireAdmin } from "@/lib/admin";
import { getBossProducer } from "@/lib/boss";
import { ensureArtifactPackDownloadUrl, type StoredLangBundle } from "@/lib/data";

const patchArtifactSchema = z.object({
  isPublic: z.boolean().optional(),
  action: z.enum(["rebuild_pack", "retranslate"]).optional(),
  userNotes: z.string().max(400, "补充说明不能超过 400 字").optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const body = patchArtifactSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      { message: body.error.issues[0]?.message ?? "参数不合法" },
      { status: 400 },
    );
  }

  const db = getDb();
  const [existing] = await db
    .select({
      artifact: translationArtifacts,
      version: modVersions,
    })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .where(eq(translationArtifacts.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ message: "翻译成品不存在" }, { status: 404 });
  }

  if (body.data.action === "rebuild_pack") {
    const storage = getR2Storage();
    if (existing.artifact.packR2Key) {
      await storage.deleteObject(existing.artifact.packR2Key).catch(() => {});
    }
    await db
      .update(translationArtifacts)
      .set({ packR2Key: null, updatedAt: new Date() })
      .where(eq(translationArtifacts.id, id));

    const rebuilt = await ensureArtifactPackDownloadUrl(id);
    return NextResponse.json({
      ok: true,
      rebuilt: true,
      fileName: rebuilt.fileName,
    });
  }

  if (body.data.action === "retranslate") {
    const notesCheck = sanitizeUserTranslationNotes(body.data.userNotes);
    if (!notesCheck.ok) {
      return NextResponse.json(
        { message: notesCheck.reason ?? "补充翻译说明包含不允许的内容" },
        { status: 400 },
      );
    }

    // Check if there is already an active translation task for this mod file or artifact
    const [inflight] = await db
      .select({ id: translationTasks.id, status: translationTasks.status })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.uploadSha256, existing.version.sourceSha256),
          eq(translationTasks.targetLang, existing.artifact.targetLang),
          inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]),
        ),
      )
      .limit(1);

    if (inflight) {
      return NextResponse.json(
        {
          message: "该模组当前已有进行中的翻译任务，请等待其完成或先在任务调度中取消",
          taskId: inflight.id,
        },
        { status: 409 },
      );
    }

    // Verify durable R2 lang bundle contains English source entries before enqueueing
    const storage = getR2Storage();
    let totalSourceEntries = 0;
    try {
      const rawBundle = await storage.getObjectText(existing.artifact.langR2Key);
      const bundle = JSON.parse(rawBundle) as StoredLangBundle;
      totalSourceEntries = Object.values(bundle.sourceNamespaces ?? {}).reduce(
        (sum, entries) => sum + Object.keys(entries ?? {}).length,
        0,
      );
    } catch {
      return NextResponse.json(
        { message: "无法读取 R2 中的词条包文件，无法执行原地重新翻译" },
        { status: 422 },
      );
    }

    if (totalSourceEntries === 0) {
      return NextResponse.json(
        { message: "该成品未保存英文原文词条（例如纯内置中文提取包），无法直接重新翻译" },
        { status: 422 },
      );
    }

    const taskId = randomUUID();
    await db.insert(translationTasks).values({
      id: taskId,
      userId: authCheck.admin.id,
      fileName: `[管理员重翻] ${existing.version.displayName} v${existing.version.modVersion}`,
      fileSize: 0,
      uploadSha256: existing.version.sourceSha256,
      tmpR2Key: null,
      targetLang: existing.artifact.targetLang,
      modVersionId: existing.version.id,
      artifactId: existing.artifact.id,
      status: "queued_translate",
      mode: "fast",
      userPrompt: notesCheck.sanitized,
      progressDone: 0,
      progressTotal: totalSourceEntries,
    });

    const boss = await getBossProducer();
    await boss.send(
      QUEUE_NAMES.MOD_TRANSLATE_FAST,
      {
        taskId,
        modVersionId: existing.version.id,
        retranslateArtifactId: existing.artifact.id,
      },
      {
        singletonKey: `translate:${taskId}`,
        retryLimit: 3,
        retryDelay: 15,
        retryBackoff: true,
        expireInSeconds: 1800,
      },
    );

    return NextResponse.json({
      ok: true,
      retranslating: true,
      taskId,
      totalEntries: totalSourceEntries,
      message: `已派发「${existing.version.displayName} v${existing.version.modVersion}」原地重新翻译任务（共 ${totalSourceEntries.toLocaleString()} 条词条）`,
    });
  }

  if (typeof body.data.isPublic === "boolean") {
    await db
      .update(translationArtifacts)
      .set({ isPublic: body.data.isPublic, updatedAt: new Date() })
      .where(eq(translationArtifacts.id, id));
  }

  return NextResponse.json({
    ok: true,
    id,
    isPublic: body.data.isPublic ?? existing.artifact.isPublic,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const db = getDb();

  const [existing] = await db
    .select()
    .from(translationArtifacts)
    .where(eq(translationArtifacts.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ message: "翻译成品不存在" }, { status: 404 });
  }

  const otherRefs = await db
    .select({ id: translationArtifacts.id })
    .from(translationArtifacts)
    .where(
      and(
        eq(translationArtifacts.langR2Key, existing.langR2Key),
        ne(translationArtifacts.id, id),
      ),
    )
    .limit(1);

  const storage = getR2Storage();
  if (otherRefs.length === 0) {
    await storage.deleteObject(existing.langR2Key).catch(() => {});
  }
  if (existing.packR2Key) {
    await storage.deleteObject(existing.packR2Key).catch(() => {});
  }

  await db.delete(translationArtifacts).where(eq(translationArtifacts.id, id));

  return NextResponse.json({ ok: true, deletedId: id });
}
