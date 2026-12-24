import { and, eq, ne, sql } from "drizzle-orm";
import { parseModArchive } from "@mod-l10n/core";
import {
  getDb,
  modVersions,
  translationCheckpoints,
  translationTasks,
} from "@mod-l10n/db";
import {
  ERROR_CODES,
  QUEUE_NAMES,
  translateJobPayloadSchema,
} from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import {
  isTaskCancelledError,
  LlmRateLimiter,
  runFastTranslationPipeline,
  TaskCancelledError,
} from "@mod-l10n/translator";
import { logger } from "../logger";
import { cleanupCancelledTask, createTaskCancellationMonitor } from "./cancellation";
import { finalizeTranslationArtifact } from "./finalize-artifact";

export async function runFastTranslateJob(
  rawPayload: unknown,
  rateLimiter: LlmRateLimiter,
  jobId?: string,
): Promise<void> {
  const { taskId } = translateJobPayloadSchema.parse(rawPayload);
  const log = logger.child({ taskId, jobId, queue: QUEUE_NAMES.MOD_TRANSLATE_FAST });
  const db = getDb();
  const storage = getR2Storage();

  const [task] = await db
    .select()
    .from(translationTasks)
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!task || !task.modVersionId || !task.tmpR2Key) {
    log.warn("Task missing modVersionId or tmpR2Key, skipping");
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
    log.warn({ modVersionId: task.modVersionId }, "modVersion record not found");
    return;
  }

  const monitor = createTaskCancellationMonitor(taskId);

  const started = await db
    .update(translationTasks)
    .set({
      status: "translating",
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
    const parsed = parseModArchive(archiveBytes, task.targetLang);

    // Restore saved checkpoints if this job is retrying after a crash or transient LLM failure
    const savedRows = await db
      .select()
      .from(translationCheckpoints)
      .where(eq(translationCheckpoints.taskId, taskId));
    const existingCheckpoints = new Map<string, Record<string, string>>();
    for (const row of savedRows) {
      existingCheckpoints.set(`${row.namespace}:${row.chunkIndex}`, row.translatedJson);
    }

    log.info(
      {
        modId: version.modId,
        namespaces: parsed.sourceLangFiles.length,
        restoredCheckpoints: existingCheckpoints.size,
      },
      "Starting fast translation pipeline",
    );

    const result = await runFastTranslationPipeline({
      modName: version.displayName,
      modId: version.modId,
      mcVersion: version.mcVersion,
      targetLang: task.targetLang,
      userNotes: task.userPrompt,
      abortSignal: monitor.signal,
      sourceLangFiles: parsed.sourceLangFiles,
      existingCheckpoints,
      rateLimiter,
      onChunkCompleted: async (progress) => {
        // Always record actually translated entries & token usage even if user just cancelled
        // (prevents quota bypass by cancelling right as an LLM chunk completes).
        const [taskRow] = await db
          .update(translationTasks)
          .set({
            progressDone: sql`greatest(${translationTasks.progressDone}, ${progress.entriesDone})`,
            progressTotal: sql`greatest(${translationTasks.progressTotal}, ${progress.entriesTotal})`,
            tokenUsed: sql`greatest(${translationTasks.tokenUsed}, ${progress.usage.totalTokens})`,
            promptTokens: sql`greatest(${translationTasks.promptTokens}, ${progress.usage.promptTokens})`,
            completionTokens: sql`greatest(${translationTasks.completionTokens}, ${progress.usage.completionTokens})`,
            updatedAt: new Date(),
          })
          .where(eq(translationTasks.id, taskId))
          .returning({ status: translationTasks.status });

        if (!taskRow || taskRow.status === "cancelled" || (await monitor.checkNow())) {
          throw new TaskCancelledError();
        }

        await db
          .insert(translationCheckpoints)
          .values({
            taskId,
            namespace: progress.namespace,
            chunkIndex: progress.chunkIndex,
            translatedJson: progress.translatedChunk,
          })
          .onConflictDoUpdate({
            target: [
              translationCheckpoints.taskId,
              translationCheckpoints.namespace,
              translationCheckpoints.chunkIndex,
            ],
            set: { translatedJson: progress.translatedChunk },
          });
      },
    });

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
      mcVersionRaw: parsed.metadata?.mcVersionRaw ?? metaJson?.mcVersionRaw ?? null,
      targetLang: task.targetLang,
      langFormat: version.langFormat === "lang" ? "lang" : "json",
      iconBytes: parsed.metadata?.iconBytes ?? null,
      tmpR2Key: task.tmpR2Key,
      abortSignal: monitor.signal,
      result,
    });

    log.info(
      {
        artifactId,
        totalEntries: result.totalEntries,
        totalTokens: result.usage.totalTokens,
        qualityStatus: result.qualityStatus,
      },
      "Fast translation completed and artifact published",
    );
  } catch (err) {
    if (isTaskCancelledError(err) || monitor.signal.aborted || (await monitor.checkNow())) {
      log.info("Fast translation job cancelled by user");
      await cleanupCancelledTask(taskId, task.tmpR2Key);
      return;
    }

    const detail = err instanceof Error ? err.message : String(err);
    log.error({ err }, "Fast translation job failed");
    await db
      .update(translationTasks)
      .set({
        status: "failed",
        errorCode: ERROR_CODES.LLM_ERROR,
        errorDetail: detail,
        updatedAt: new Date(),
      })
      .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")));
    throw err;
  } finally {
    monitor.stop();
  }
}
