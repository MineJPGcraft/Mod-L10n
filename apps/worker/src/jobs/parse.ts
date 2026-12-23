import { and, eq, ne } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { ArchiveSecurityError } from "@mod-l10n/core";
import {
  getDb,
  mods,
  modVersions,
  translationArtifacts,
  translationTasks,
} from "@mod-l10n/db";
import {
  ERROR_CODES,
  NON_RETRYABLE_ERROR_CODES,
  parseJobPayloadSchema,
  QUEUE_NAMES,
  type ErrorCode,
} from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { isTaskCancelledError, TaskCancelledError } from "@mod-l10n/translator";
import { logger } from "../logger";
import { parseArchiveOffThread } from "../parse-worker-thread";
import { cleanupCancelledTask, createTaskCancellationMonitor } from "./cancellation";

export async function runParseJob(
  boss: PgBoss,
  rawPayload: unknown,
  jobId?: string,
): Promise<void> {
  const { taskId } = parseJobPayloadSchema.parse(rawPayload);
  const log = logger.child({ taskId, jobId, queue: QUEUE_NAMES.MOD_PARSE });
  const db = getDb();
  const storage = getR2Storage();

  const [task] = await db
    .select()
    .from(translationTasks)
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!task) {
    log.warn("Task not found, skipping parse job");
    return;
  }

  if (
    task.status === "completed" ||
    task.status === "reused_artifact" ||
    task.status === "cancelled"
  ) {
    log.info({ status: task.status }, "Task already terminal or cancelled, skipping");
    return;
  }

  const monitor = createTaskCancellationMonitor(taskId);

  const updated = await db
    .update(translationTasks)
    .set({
      status: "parsing",
      attempt: task.attempt + 1,
      updatedAt: new Date(),
    })
    .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")))
    .returning({ id: translationTasks.id });

  if (updated.length === 0) {
    monitor.stop();
    await cleanupCancelledTask(taskId, task.tmpR2Key);
    return;
  }

  try {
    if (!task.tmpR2Key) {
      throw new ArchiveSecurityError(ERROR_CODES.UPLOAD_MISSING, "未找到上传的临时模组对象 Key");
    }

    const exists = await storage.objectExists(task.tmpR2Key);
    if (!exists.exists) {
      throw new ArchiveSecurityError(ERROR_CODES.UPLOAD_MISSING, "R2 中不存在对应的上传文件");
    }

    log.info({ tmpR2Key: task.tmpR2Key }, "Downloading uploaded archive from R2");
    const archiveBytes = await storage.getObjectBytes(task.tmpR2Key);

    const { actualSha256, parsed } = await parseArchiveOffThread(archiveBytes, task.targetLang);

    if (await monitor.checkNow()) {
      throw new TaskCancelledError();
    }

    // Layer-1 re-check with server-verified SHA-256
    const existingBySha = await db
      .select({
        modVersionId: modVersions.id,
        artifactId: translationArtifacts.id,
      })
      .from(modVersions)
      .innerJoin(
        translationArtifacts,
        and(
          eq(translationArtifacts.modVersionId, modVersions.id),
          eq(translationArtifacts.targetLang, task.targetLang),
        ),
      )
      .where(eq(modVersions.sourceSha256, actualSha256))
      .limit(1);

    if (existingBySha[0]) {
      log.info({ artifactId: existingBySha[0].artifactId }, "Matched existing artifact by verified SHA-256");
      await db
        .update(translationTasks)
        .set({
          status: "reused_artifact",
          modVersionId: existingBySha[0].modVersionId,
          artifactId: existingBySha[0].artifactId,
          uploadSha256: actualSha256,
          updatedAt: new Date(),
        })
        .where(eq(translationTasks.id, taskId));
      await storage.deleteObject(task.tmpR2Key).catch(() => {});
      return;
    }

    const loader = parsed.metadata?.loader ?? "unknown";
    const modId =
      parsed.metadata?.modId ??
      task.fileName
        .replace(/\.(jar|zip)$/i, "")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .slice(0, 64);
    const displayName = parsed.metadata?.displayName ?? modId;
    const modVersion = parsed.metadata?.modVersion ?? "0.0.0";
    const mcVersion = parsed.metadata?.mcVersion ?? "unknown";
    const langFormat = parsed.sourceLangFiles[0]?.format ?? "json";

    // Layer-2 metadata deduplication: same (loader, mod_id, mod_version, mc_version)
    if (parsed.metadata) {
      const existingByMeta = await db
        .select({
          modVersionId: modVersions.id,
          artifactId: translationArtifacts.id,
        })
        .from(modVersions)
        .innerJoin(
          translationArtifacts,
          and(
            eq(translationArtifacts.modVersionId, modVersions.id),
            eq(translationArtifacts.targetLang, task.targetLang),
          ),
        )
        .where(
          and(
            eq(modVersions.loader, loader),
            eq(modVersions.modId, modId),
            eq(modVersions.modVersion, modVersion),
            eq(modVersions.mcVersion, mcVersion),
          ),
        )
        .limit(1);

      if (existingByMeta[0]) {
        log.info(
          { artifactId: existingByMeta[0].artifactId, modId, modVersion, mcVersion },
          "Layer-2 metadata dedup hit; reusing existing translation artifact",
        );
        await db
          .update(translationTasks)
          .set({
            status: "reused_artifact",
            modVersionId: existingByMeta[0].modVersionId,
            artifactId: existingByMeta[0].artifactId,
            uploadSha256: actualSha256,
            updatedAt: new Date(),
          })
          .where(eq(translationTasks.id, taskId));
        await storage.deleteObject(task.tmpR2Key).catch(() => {});
        return;
      }
    }

    // Persist mod & mod_version records
    const [modRecord] = await db
      .insert(mods)
      .values({
        modId,
        loader,
        displayName,
        description: parsed.metadata?.description ?? null,
      })
      .onConflictDoUpdate({
        target: [mods.loader, mods.modId],
        set: {
          displayName,
          description: parsed.metadata?.description ?? null,
          updatedAt: new Date(),
        },
      })
      .returning({ id: mods.id });

    const [versionRecord] = await db
      .insert(modVersions)
      .values({
        modRecordId: modRecord!.id,
        modId,
        loader,
        modVersion,
        mcVersion,
        displayName,
        sourceSha256: actualSha256,
        langFormat,
        metaJson: {
          mcVersionRaw: parsed.metadata?.mcVersionRaw ?? null,
          fallbackReasons: parsed.fallbackReasons,
          nestedJars: parsed.manifest.nestedJars,
          nonStandardLocalizationPaths: parsed.manifest.nonStandardLocalizationPaths,
        },
      })
      .onConflictDoUpdate({
        target: modVersions.sourceSha256,
        set: {
          displayName,
          mcVersion,
          langFormat,
        },
      })
      .returning({ id: modVersions.id });

    const modVersionId = versionRecord!.id;
    const totalEntries = parsed.sourceLangFiles.reduce(
      (sum, lf) => sum + Object.keys(lf.entries).length,
      0,
    );

    const mode = parsed.needsAgentFallback ? "agent_fallback" : "fast";
    const targetQueue =
      mode === "fast" ? QUEUE_NAMES.MOD_TRANSLATE_FAST : QUEUE_NAMES.MOD_TRANSLATE_AGENT;

    if (await monitor.checkNow()) {
      throw new TaskCancelledError();
    }

    const queuedRows = await db
      .update(translationTasks)
      .set({
        modVersionId,
        uploadSha256: actualSha256,
        mode,
        status: "queued_translate",
        progressDone: 0,
        progressTotal: totalEntries,
        updatedAt: new Date(),
      })
      .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")))
      .returning({ id: translationTasks.id });

    if (queuedRows.length === 0) {
      throw new TaskCancelledError();
    }

    await boss.send(
      targetQueue,
      { taskId, modVersionId },
      {
        singletonKey: `translate:${taskId}`,
        retryLimit: mode === "fast" ? 3 : 1,
        retryDelay: 15,
        retryBackoff: true,
        expireInSeconds: mode === "fast" ? 1800 : 900,
      },
    );

    log.info(
      { modId, loader, modVersion, mcVersion, mode, totalEntries, targetQueue },
      "Mod parsed and dispatched to translation queue",
    );
  } catch (err) {
    if (isTaskCancelledError(err) || monitor.signal.aborted || (await monitor.checkNow())) {
      log.info("Parse job cancelled by user");
      await cleanupCancelledTask(taskId, task.tmpR2Key);
      return;
    }

    const errorCode: ErrorCode =
      err instanceof ArchiveSecurityError ? err.code : ERROR_CODES.INTERNAL_ERROR;
    const errorDetail = err instanceof Error ? err.message : String(err);

    log.error({ err, errorCode }, "Parse job failed");

    await db
      .update(translationTasks)
      .set({
        status: "failed",
        errorCode,
        errorDetail,
        updatedAt: new Date(),
      })
      .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")));

    // Do not retry non-retryable security/archive errors
    if (NON_RETRYABLE_ERROR_CODES.has(errorCode)) {
      if (task.tmpR2Key) {
        await storage.deleteObject(task.tmpR2Key).catch(() => {});
      }
      return;
    }
    throw err;
  } finally {
    monitor.stop();
  }
}
