import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, translationTasks } from "@mod-l10n/db";
import { ERROR_CODES, QUEUE_NAMES } from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { getBossProducer } from "@/lib/boss";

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

  const storage = getR2Storage();
  const exists = await storage.objectExists(task.tmpR2Key);
  if (!exists.exists) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.UPLOAD_MISSING,
        message: "尚未在对象存储检测到已上传的文件，请重试上传",
      },
      { status: 400 },
    );
  }

  // Transition state to queued_parse and enqueue parse job in pg-boss
  await db
    .update(translationTasks)
    .set({
      status: "queued_parse",
      updatedAt: new Date(),
    })
    .where(eq(translationTasks.id, taskId));

  const boss = await getBossProducer();
  await boss.send(
    QUEUE_NAMES.MOD_PARSE,
    { taskId },
    {
      singletonKey: `parse:${taskId}`,
      retryLimit: 2,
      retryDelay: 10,
      retryBackoff: true,
      expireInSeconds: 300,
    },
  );

  return NextResponse.json({
    taskId,
    status: "queued_parse",
  });
}
