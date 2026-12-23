import { eq } from "drizzle-orm";
import { getDb, translationTasks } from "@mod-l10n/db";
import { QUEUE_NAMES } from "@mod-l10n/shared";
import { getBossProducer } from "./boss";

/**
 * Transitions a task from `awaiting_upload` to `queued_parse` and enqueues `mod.parse`.
 * Reverts status back to `awaiting_upload` if pg-boss enqueue fails so the task never gets wedged.
 */
export async function markUploadedAndEnqueueParse(taskId: string): Promise<void> {
  const db = getDb();
  const boss = await getBossProducer();

  await db
    .update(translationTasks)
    .set({
      status: "queued_parse",
      errorCode: null,
      errorDetail: null,
      updatedAt: new Date(),
    })
    .where(eq(translationTasks.id, taskId));

  try {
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
  } catch (err) {
    await db
      .update(translationTasks)
      .set({
        status: "awaiting_upload",
        updatedAt: new Date(),
      })
      .where(eq(translationTasks.id, taskId))
      .catch(() => {});
    throw err;
  }
}
