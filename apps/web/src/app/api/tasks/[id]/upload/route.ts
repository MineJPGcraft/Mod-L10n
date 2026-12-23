import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, translationTasks } from "@mod-l10n/db";
import { ERROR_CODES, getEnv } from "@mod-l10n/shared";
import { buildTmpModKey, getR2Storage } from "@mod-l10n/storage";
import { getCurrentUserWithRole } from "@/lib/admin";
import { markUploadedAndEnqueueParse } from "@/lib/enqueue-parse";

/**
 * Same-origin fallback upload endpoint.
 * Used automatically when browser direct-to-R2 presigned PUT fails (e.g. missing R2 CORS or network block).
 * Streams the file to R2 server-side, then transitions the task to `queued_parse` and enqueues `mod.parse`.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: taskId } = await context.params;
  const env = getEnv();
  const currentUser = await getCurrentUserWithRole();

  if (currentUser?.banned) {
    return NextResponse.json(
      { errorCode: ERROR_CODES.USER_BANNED, message: "当前账号已被限制上传" },
      { status: 403 },
    );
  }

  if (!currentUser && !env.ALLOW_ANONYMOUS_UPLOAD) {
    return NextResponse.json(
      { errorCode: ERROR_CODES.UNAUTHORIZED, message: "请先登录" },
      { status: 401 },
    );
  }

  const db = getDb();
  const [task] = await db
    .select()
    .from(translationTasks)
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!task) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  if (task.userId && currentUser && task.userId !== currentUser.id && currentUser.role !== "admin") {
    return NextResponse.json({ message: "无权操作该任务" }, { status: 403 });
  }

  if (task.status !== "awaiting_upload") {
    return NextResponse.json({
      taskId: task.id,
      status: task.status,
      alreadyConfirmed: true,
    });
  }

  try {
    const arrayBuffer = await request.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const maxBytes = env.MAX_UPLOAD_SIZE_MB * 1024 * 1024;

    if (bytes.byteLength === 0) {
      return NextResponse.json(
        { errorCode: ERROR_CODES.UPLOAD_MISSING, message: "上传文件内容为空" },
        { status: 400 },
      );
    }
    if (bytes.byteLength > maxBytes) {
      return NextResponse.json(
        { errorCode: ERROR_CODES.FILE_TOO_LARGE, message: `文件超过大小上限 (${env.MAX_UPLOAD_SIZE_MB} MB)` },
        { status: 413 },
      );
    }

    const tmpR2Key = task.tmpR2Key ?? buildTmpModKey(taskId);
    const storage = getR2Storage();

    await storage.putObject({
      key: tmpR2Key,
      body: bytes,
      contentType: "application/java-archive",
    });

    if (!task.tmpR2Key) {
      await db
        .update(translationTasks)
        .set({ tmpR2Key, updatedAt: new Date() })
        .where(eq(translationTasks.id, taskId));
    }

    await markUploadedAndEnqueueParse(taskId);

    return NextResponse.json({
      taskId,
      status: "queued_parse",
      viaProxyFallback: true,
    });
  } catch (err) {
    console.error("[api/tasks/upload] fallback upload failed:", err);
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.INTERNAL_ERROR,
        message: err instanceof Error ? `服务端中转上传失败：${err.message}` : "服务端中转上传失败",
      },
      { status: 500 },
    );
  }
}
