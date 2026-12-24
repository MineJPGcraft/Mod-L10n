import { and, eq, ne, sql } from "drizzle-orm";
import { parseModArchive } from "@mod-l10n/core";
import { getDb, modVersions, translationTasks } from "@mod-l10n/db";
import {
  ERROR_CODES,
  getEnv,
  QUEUE_NAMES,
  translateJobPayloadSchema,
} from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import {
  isTaskCancelledError,
  runAgentFallbackPipeline,
  TaskCancelledError,
} from "@mod-l10n/translator";
import { logger } from "../logger";
import { cleanupCancelledTask, createTaskCancellationMonitor } from "./cancellation";
import { finalizeTranslationArtifact } from "./finalize-artifact";

export async function runAgentFallbackJob(
  rawPayload: unknown,
  jobId?: string,
): Promise<void> {
  const { taskId } = translateJobPayloadSchema.parse(rawPayload);
  const log = logger.child({ taskId, jobId, queue: QUEUE_NAMES.MOD_TRANSLATE_AGENT });
  const db = getDb();
  const storage = getR2Storage();
  const env = getEnv();

  const [task] = await db
    .select()
    .from(translationTasks)
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!task || !task.modVersionId || !task.tmpR2Key) {
    log.warn("Fallback task missing modVersionId or tmpR2Key, skipping");
    return;
  }

  if (
    task.status === "completed" ||
    task.status === "reused_artifact" ||
    task.status === "cancelled"
  ) {
    return;
  }

  const [version] = await db
    .select()
    .from(modVersions)
    .where(eq(modVersions.id, task.modVersionId))
    .limit(1);

  if (!version) {
    return;
  }

  const monitor = createTaskCancellationMonitor(taskId);

  const started = await db
    .update(translationTasks)
    .set({
      status: "translating",
      mode: "agent_fallback",
      attempt: task.attempt + 1,
      errorCode: null,
      errorDetail: null,
      updatedAt: new Date(),
    })
    .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")))
    .returning({ id: translationTasks.id });

  if (started.length === 0) {
    monitor.stop();
    await cleanupCancelledTask(taskId, task.tmpR2Key);
    return;
  }

  try {
    const archiveBytes = await storage.getObjectBytes(task.tmpR2Key);
    const initialParse = parseModArchive(archiveBytes, task.targetLang);

    log.info(
      { modId: version.modId, reasons: initialParse.fallbackReasons },
      "Starting isolated agent fallback exploration",
    );

    // Enforce hard timeout around fallback agent execution
    const result = await Promise.race([
      runAgentFallbackPipeline({
        taskId,
        archiveBytes,
        initialParse,
        targetLang: task.targetLang,
        userNotes: task.userPrompt,
        abortSignal: monitor.signal,
        onProgress: async (done, total) => {
          // Persist actually translated entries even if user cancelled mid-flight
          const [taskRow] = await db
            .update(translationTasks)
            .set({
              progressDone: sql`greatest(${translationTasks.progressDone}, ${done})`,
              progressTotal: sql`greatest(${translationTasks.progressTotal}, ${total})`,
              updatedAt: new Date(),
            })
            .where(eq(translationTasks.id, taskId))
            .returning({ status: translationTasks.status });

          if (!taskRow || taskRow.status === "cancelled" || (await monitor.checkNow())) {
            throw new TaskCancelledError();
          }
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`高级探索 Agent 超时 (${env.AGENT_FALLBACK_TIMEOUT_MS}ms)`)),
          env.AGENT_FALLBACK_TIMEOUT_MS,
        ),
      ),
    ]);

    if (await monitor.checkNow()) {
      throw new TaskCancelledError();
    }

    const metaJson = version.metaJson as { mcVersionRaw?: string | null } | null;
    const artifactId = await finalizeTranslationArtifact({
      taskId,
      modVersionId: version.id,
      modId: version.modId,
      modName: version.displayName,
      modVersion: version.modVersion,
      mcVersion: version.mcVersion,
      mcVersionRaw: initialParse.metadata?.mcVersionRaw ?? metaJson?.mcVersionRaw ?? null,
      targetLang: task.targetLang,
      langFormat: version.langFormat === "lang" ? "lang" : "json",
      iconBytes: initialParse.metadata?.iconBytes ?? null,
      tmpR2Key: task.tmpR2Key,
      createdByUserId: task.userId,
      abortSignal: monitor.signal,
      result,
    });

    log.info({ artifactId, totalEntries: result.totalEntries }, "Agent fallback translation completed");
  } catch (err) {
    if (isTaskCancelledError(err) || monitor.signal.aborted || (await monitor.checkNow())) {
      log.info("Agent fallback job cancelled by user");
      await cleanupCancelledTask(taskId, task.tmpR2Key);
      return;
    }

    const detail = err instanceof Error ? err.message : String(err);
    const isTimeout = detail.includes("超时");
    log.error({ err }, "Agent fallback job failed");
    await db
      .update(translationTasks)
      .set({
        status: "failed",
        errorCode: isTimeout ? ERROR_CODES.AGENT_TIMEOUT : ERROR_CODES.NO_LANG_FILES,
        errorDetail: detail,
        updatedAt: new Date(),
      })
      .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")));
  } finally {
    monitor.stop();
  }
}
