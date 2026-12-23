import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, translationTasks } from "@mod-l10n/db";
import { ERROR_CODES, QUEUE_NAMES } from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { requireAdmin } from "@/lib/admin";
import { getBossProducer } from "@/lib/boss";

const taskActionSchema = z.object({
  action: z.enum(["retry", "retry_agent", "cancel"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const parsed = taskActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ message: "非法操作类型" }, { status: 400 });
  }

  const db = getDb();
  const [task] = await db
    .select()
    .from(translationTasks)
    .where(eq(translationTasks.id, id))
    .limit(1);

  if (!task) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  if (parsed.data.action === "cancel") {
    await db
      .update(translationTasks)
      .set({
        status: "cancelled",
        errorCode: ERROR_CODES.TASK_CANCELLED,
        errorDetail: `已由管理员 (${authCheck.admin.email}) 强制终止`,
        updatedAt: new Date(),
      })
      .where(eq(translationTasks.id, id));
    return NextResponse.json({ ok: true, status: "cancelled" });
  }

  // Retry requires the uploaded tmp file to still exist in R2
  if (!task.tmpR2Key) {
    return NextResponse.json(
      { message: "该任务的临时 .jar 文件已被清理，无法重试，请重新上传" },
      { status: 400 },
    );
  }
  const storage = getR2Storage();
  const exists = await storage.objectExists(task.tmpR2Key).catch(() => ({ exists: false }));
  if (!exists.exists) {
    return NextResponse.json(
      { message: "R2 中已不存在该任务的临时 .jar 文件，无法重试" },
      { status: 400 },
    );
  }

  const boss = await getBossProducer();

  if (parsed.data.action === "retry_agent" && task.modVersionId) {
    await db
      .update(translationTasks)
      .set({
        status: "queued_translate",
        mode: "agent_fallback",
        errorCode: null,
        errorDetail: null,
        updatedAt: new Date(),
      })
      .where(eq(translationTasks.id, id));

    await boss.send(
      QUEUE_NAMES.MOD_TRANSLATE_AGENT,
      { taskId: id, modVersionId: task.modVersionId },
      { retryLimit: 1, expireInSeconds: 900 },
    );
    return NextResponse.json({ ok: true, status: "queued_translate", mode: "agent_fallback" });
  }

  await db
    .update(translationTasks)
    .set({
      status: "queued_parse",
      mode: parsed.data.action === "retry_agent" ? "agent_fallback" : "fast",
      errorCode: null,
      errorDetail: null,
      updatedAt: new Date(),
    })
    .where(eq(translationTasks.id, id));

  await boss.send(
    QUEUE_NAMES.MOD_PARSE,
    { taskId: id },
    { retryLimit: 2, expireInSeconds: 300 },
  );

  return NextResponse.json({ ok: true, status: "queued_parse" });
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
    .select({ tmpR2Key: translationTasks.tmpR2Key })
    .from(translationTasks)
    .where(eq(translationTasks.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  if (existing.tmpR2Key) {
    const storage = getR2Storage();
    await storage.deleteObject(existing.tmpR2Key).catch(() => {});
  }

  await db.delete(translationTasks).where(eq(translationTasks.id, id));
  return NextResponse.json({ ok: true, deletedId: id });
}
