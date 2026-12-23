import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, translationCheckpoints, translationTasks } from "@mod-l10n/db";
import { ACTIVE_TASK_STATUSES, ERROR_CODES, getEnv, type TaskStatus } from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { getCurrentUserWithRole } from "@/lib/admin";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const env = getEnv();
  const currentUser = await getCurrentUserWithRole();

  const db = getDb();
  const [task] = await db
    .select({
      id: translationTasks.id,
      userId: translationTasks.userId,
      status: translationTasks.status,
      tmpR2Key: translationTasks.tmpR2Key,
    })
    .from(translationTasks)
    .where(eq(translationTasks.id, id))
    .limit(1);

  if (!task) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  // Ownership check: owner or admin; anonymous only allowed when task is anonymous & allowed by config
  const isOwner = Boolean(currentUser && task.userId && currentUser.id === task.userId);
  const isAdmin = Boolean(currentUser && currentUser.role === "admin" && !currentUser.banned);
  const isAnonymousAllowed = !task.userId && env.ALLOW_ANONYMOUS_UPLOAD;

  if (!isOwner && !isAdmin && !isAnonymousAllowed) {
    return NextResponse.json(
      {
        errorCode: currentUser ? ERROR_CODES.FORBIDDEN : ERROR_CODES.UNAUTHORIZED,
        message: currentUser ? "无权取消他人的翻译任务" : "请先登录后再操作",
      },
      { status: currentUser ? 403 : 401 },
    );
  }

  const currentStatus = task.status as TaskStatus;
  if (currentStatus === "cancelled") {
    return NextResponse.json({ ok: true, status: "cancelled" });
  }

  if (!ACTIVE_TASK_STATUSES.includes(currentStatus)) {
    return NextResponse.json(
      { message: "该任务已结束，无法取消" },
      { status: 409 },
    );
  }

  const [updated] = await db
    .update(translationTasks)
    .set({
      status: "cancelled",
      errorCode: ERROR_CODES.TASK_CANCELLED,
      errorDetail: "已由用户取消",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(translationTasks.id, id),
        inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]),
      ),
    )
    .returning({ id: translationTasks.id });

  if (!updated) {
    return NextResponse.json({ message: "任务状态已变更，请刷新查看" }, { status: 409 });
  }

  // Best-effort immediate cleanup for tasks still in awaiting_upload; running jobs also clean up on abort
  if (currentStatus === "awaiting_upload" && task.tmpR2Key) {
    const storage = getR2Storage();
    await storage.deleteObject(task.tmpR2Key).catch(() => {});
  }
  await db
    .delete(translationCheckpoints)
    .where(eq(translationCheckpoints.taskId, id))
    .catch(() => {});

  return NextResponse.json({ ok: true, status: "cancelled" });
}
