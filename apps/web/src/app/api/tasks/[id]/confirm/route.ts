import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, translationTasks } from "@mod-l10n/db";
import { ERROR_CODES } from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { markUploadedAndEnqueueParse } from "@/lib/enqueue-parse";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: taskId } = await context.params;
  const db = getDb();

  const [task] = await db
    .select()
    .from(translationTasks)
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!task) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  if (task.status !== "awaiting_upload") {
    return NextResponse.json({
      taskId: task.id,
      status: task.status,
      alreadyConfirmed: true,
    });
  }

  if (!task.tmpR2Key) {
    return NextResponse.json(
      { errorCode: ERROR_CODES.UPLOAD_MISSING, message: "任务缺少临时存储路径" },
      { status: 400 },
    );
  }

  try {
    const storage = getR2Storage();
    const exists = await storage.objectExists(task.tmpR2Key);
    if (!exists.exists) {
      return NextResponse.json(
        {
          errorCode: ERROR_CODES.UPLOAD_MISSING,
          message: "尚未在对象存储检测到已上传的文件，请重新上传",
        },
        { status: 400 },
      );
    }

    await markUploadedAndEnqueueParse(taskId);

    return NextResponse.json({
      taskId,
      status: "queued_parse",
    });
  } catch (err) {
    console.error("[api/tasks/confirm] failed:", err);
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.INTERNAL_ERROR,
        message: err instanceof Error ? `确认入队失败：${err.message}` : "确认入队失败",
      },
      { status: 500 },
    );
  }
}
