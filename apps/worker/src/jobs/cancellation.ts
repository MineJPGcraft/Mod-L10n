import { eq } from "drizzle-orm";
import { getDb, translationCheckpoints, translationTasks } from "@mod-l10n/db";
import { getR2Storage } from "@mod-l10n/storage";
import { TaskCancelledError } from "@mod-l10n/translator";

export interface TaskCancellationMonitor {
  signal: AbortSignal;
  checkNow: () => Promise<boolean>;
  stop: () => void;
}

/**
 * Watches a running task row in PostgreSQL so user cancellation immediately
 * aborts in-flight LLM requests and halts worker execution.
 */
export function createTaskCancellationMonitor(
  taskId: string,
  pollIntervalMs = 1200,
): TaskCancellationMonitor {
  const controller = new AbortController();
  const db = getDb();

  const checkNow = async (): Promise<boolean> => {
    if (controller.signal.aborted) return true;
    try {
      const [row] = await db
        .select({ status: translationTasks.status })
        .from(translationTasks)
        .where(eq(translationTasks.id, taskId))
        .limit(1);

      if (!row || row.status === "cancelled") {
        controller.abort(new TaskCancelledError());
        return true;
      }
      return false;
    } catch {
      return controller.signal.aborted;
    }
  };

  const timer = setInterval(() => {
    void checkNow();
  }, pollIntervalMs);
  timer.unref?.();

  return {
    signal: controller.signal,
    checkNow,
    stop: () => clearInterval(timer),
  };
}

export async function cleanupCancelledTask(
  taskId: string,
  tmpR2Key: string | null,
): Promise<void> {
  const db = getDb();
  const storage = getR2Storage();

  await db
    .delete(translationCheckpoints)
    .where(eq(translationCheckpoints.taskId, taskId))
    .catch(() => {});

  if (tmpR2Key) {
    await storage.deleteObject(tmpR2Key).catch(() => {});
  }
}
