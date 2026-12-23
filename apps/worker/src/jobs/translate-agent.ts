import { eq } from "drizzle-orm";
import { parseModArchive } from "@mod-l10n/core";
import { getDb, modVersions, translationTasks } from "@mod-l10n/db";
import {
  ERROR_CODES,
  getEnv,
  QUEUE_NAMES,
  translateJobPayloadSchema,
} from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { runAgentFallbackPipeline } from "@mod-l10n/translator";
import { logger } from "../logger";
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

  if (task.status === "completed" || task.status === "reused_artifact") {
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

  await db
    .update(translationTasks)
    .set({
      status: "translating",
      mode: "agent_fallback",
      attempt: task.attempt + 1,
      errorCode: null,
      errorDetail: null,
      updatedAt: new Date(),
    })
    .where(eq(translationTasks.id, taskId));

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
        onProgress: async (done, total) => {
          await db
            .update(translationTasks)
            .set({
              progressDone: done,
              progressTotal: total,
              updatedAt: new Date(),
            })
            .where(eq(translationTasks.id, taskId));
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`高级探索 Agent 超时 (${env.AGENT_FALLBACK_TIMEOUT_MS}ms)`)),
          env.AGENT_FALLBACK_TIMEOUT_MS,
        ),
      ),
    ]);

    const artifactId = await finalizeTranslationArtifact({
      taskId,
      modVersionId: version.id,
      modId: version.modId,
      modName: version.displayName,
      modVersion: version.modVersion,
      mcVersion: version.mcVersion,
      targetLang: task.targetLang,
      langFormat: version.langFormat === "lang" ? "lang" : "json",
      iconBytes: initialParse.metadata?.iconBytes ?? null,
      tmpR2Key: task.tmpR2Key,
      result,
    });

    log.info({ artifactId, totalEntries: result.totalEntries }, "Agent fallback translation completed");
  } catch (err) {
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
      .where(eq(translationTasks.id, taskId));
  }
}
