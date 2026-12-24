import { and, desc, eq, gte, ne, sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import {
  ArchiveSecurityError,
  evaluateCrossFormatKeyCompatibility,
  isReliableModVersion,
} from "@mod-l10n/core";
import {
  getDb,
  mods,
  modVersions,
  translationArtifacts,
  translationTasks,
  userDailyQuotaLedger,
} from "@mod-l10n/db";
import {
  ERROR_CODES,
  getEnv,
  getStartOfDayUtc8,
  getUsageDateUtc8,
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
import { finalizeTranslationArtifact } from "./finalize-artifact";

export async function runParseJob(
  boss: PgBoss,
  rawPayload: unknown,
  jobId?: string,
): Promise<void> {
  const { taskId } = parseJobPayloadSchema.parse(rawPayload);
  const log = logger.child({ taskId, jobId, queue: QUEUE_NAMES.MOD_PARSE });
  const db = getDb();
  const storage = getR2Storage();
  const env = getEnv();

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

    // Reject non-mod archives early so they never enter AI translation or agent exploration mode
    if (!parsed.modValidation.isModArchive) {
      throw new ArchiveSecurityError(
        ERROR_CODES.NOT_A_MOD_ARCHIVE,
        parsed.modValidation.reason ?? "上传的文件不是有效的 Minecraft 模组压缩包，无法进行汉化",
      );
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
    const langFormat =
      parsed.sourceLangFiles[0]?.format ??
      parsed.existingTargetLangFiles[0]?.format ??
      "json";

    // Layer-2 metadata deduplication: same (mod_id, mod_version, target_lang),
    // independent of mod loader, Minecraft version, or .lang/.json container format.
    // - Same langFormat (.json <-> .json or .lang <-> .lang): reuse directly.
    // - Cross langFormat (.lang <-> .json, e.g. Forge 1.12.2 vs Fabric 1.20.6):
    //   verify >= 85% key coverage against the candidate's stored R2 langs/ JSON bundle
    //   so synced multi-version mods reuse seamlessly while unrelated major rewrites do not collide.
    // Skip when modVersion is an unresolved placeholder/default (e.g. "${file.jarVersion}" or "0.0.0").
    if (parsed.metadata && isReliableModVersion(modVersion)) {
      const normalizedModId = modId.trim().toLowerCase();
      const normalizedModVersion = modVersion.trim().toLowerCase();

      const candidateRows = await db
        .select({
          modVersionId: modVersions.id,
          artifactId: translationArtifacts.id,
          langFormat: modVersions.langFormat,
          langR2Key: translationArtifacts.langR2Key,
          entryCount: translationArtifacts.entryCount,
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
            eq(sql`lower(${modVersions.modId})`, normalizedModId),
            eq(sql`lower(btrim(${modVersions.modVersion}))`, normalizedModVersion),
          ),
        )
        .orderBy(
          sql`CASE WHEN ${modVersions.langFormat} = ${langFormat} THEN 0 ELSE 1 END`,
          desc(translationArtifacts.entryCount),
          desc(translationArtifacts.createdAt),
        )
        .limit(5);

      let matchedCandidate: {
        modVersionId: string;
        artifactId: string;
        crossFormat: boolean;
        coverageRatio?: number;
      } | null = null;

      // Lazily build incoming key map only if we encounter a cross-format candidate
      let incomingNamespaces: Record<string, Record<string, string>> | null = null;

      for (const candidate of candidateRows) {
        if (candidate.langFormat === langFormat) {
          matchedCandidate = {
            modVersionId: candidate.modVersionId,
            artifactId: candidate.artifactId,
            crossFormat: false,
          };
          break;
        }

        if (!incomingNamespaces) {
          incomingNamespaces = {};
          const incomingFiles =
            parsed.sourceLangFiles.length > 0
              ? parsed.sourceLangFiles
              : parsed.existingTargetLangFiles;
          for (const lf of incomingFiles) {
            incomingNamespaces[lf.namespace] = {
              ...(incomingNamespaces[lf.namespace] ?? {}),
              ...lf.entries,
            };
          }
        }

        try {
          const rawBundle = await storage.getObjectText(candidate.langR2Key);
          const bundle = JSON.parse(rawBundle) as {
            namespaces?: Record<string, Record<string, string>>;
            sourceNamespaces?: Record<string, Record<string, string>>;
          };
          const existingNamespaces = bundle.namespaces ?? bundle.sourceNamespaces ?? {};
          const check = evaluateCrossFormatKeyCompatibility({
            incomingNamespaces,
            existingNamespaces,
          });
          if (check.compatible) {
            matchedCandidate = {
              modVersionId: candidate.modVersionId,
              artifactId: candidate.artifactId,
              crossFormat: true,
              coverageRatio: check.coverageRatio,
            };
            break;
          }
          log.info(
            {
              candidateArtifactId: candidate.artifactId,
              modId,
              modVersion,
              incomingFormat: langFormat,
              candidateFormat: candidate.langFormat,
              coverageRatio: Number(check.coverageRatio.toFixed(3)),
              matchedKeys: check.matchedKeys,
              incomingKeys: check.incomingKeys,
            },
            "Cross-format candidate key coverage below threshold; skipping reuse",
          );
        } catch (err) {
          log.warn(
            { err, candidateArtifactId: candidate.artifactId, langR2Key: candidate.langR2Key },
            "Failed to inspect candidate R2 lang bundle for cross-format reuse",
          );
        }
      }

      if (matchedCandidate) {
        log.info(
          {
            artifactId: matchedCandidate.artifactId,
            modId,
            modVersion,
            loader,
            mcVersion,
            langFormat,
            crossFormat: matchedCandidate.crossFormat,
            coverageRatio: matchedCandidate.coverageRatio,
          },
          "Layer-2 mod-version dedup hit (cross-loader/MC/format); reusing existing translation artifact",
        );
        await db
          .update(translationTasks)
          .set({
            status: "reused_artifact",
            modVersionId: matchedCandidate.modVersionId,
            artifactId: matchedCandidate.artifactId,
            uploadSha256: actualSha256,
            updatedAt: new Date(),
          })
          .where(eq(translationTasks.id, taskId));
        await storage.deleteObject(task.tmpR2Key).catch(() => {});
        return;
      }
    }

    const builtin = parsed.builtinTranslation;
    const hasValidBuiltin = Boolean(builtin?.isValid);

    // Reject valid mods that contain no language files or localizable assets at all (e.g. pure code/library mods)
    if (!hasValidBuiltin && !parsed.modValidation.hasTranslatableContent) {
      throw new ArchiveSecurityError(
        ERROR_CODES.NO_LANG_FILES,
        "该模组未包含任何语言或本地化文本文件（可能是纯底层前置库或无需汉化的优化模组），无需进行汉化",
      );
    }

    const totalEntries = parsed.sourceLangFiles.reduce(
      (sum, lf) => sum + Object.keys(lf.entries).length,
      0,
    );

    // Enforce per-user daily translated entry quota (including cancelled/deleted tasks' translated entries)
    if (!hasValidBuiltin && task.userId) {
      const dayStart = getStartOfDayUtc8();
      const usageDate = getUsageDateUtc8();
      const [[entryUsageRow], ledgerRow] = await Promise.all([
        db
          .select({
            used: sql<number>`coalesce(sum(${translationTasks.progressDone}), 0)::int`,
          })
          .from(translationTasks)
          .where(
            and(
              eq(translationTasks.userId, task.userId),
              ne(translationTasks.id, taskId),
              gte(translationTasks.createdAt, dayStart),
              ne(translationTasks.mode, "builtin_extract"),
              ne(translationTasks.status, "reused_artifact"),
            ),
          ),
        db
          .select({
            deletedTranslatedEntries: userDailyQuotaLedger.deletedTranslatedEntries,
          })
          .from(userDailyQuotaLedger)
          .where(
            and(
              eq(userDailyQuotaLedger.userId, task.userId),
              eq(userDailyQuotaLedger.usageDate, usageDate),
            ),
          )
          .limit(1)
          .then((rows) => rows[0] ?? null)
          .catch(() => null),
      ]);

      const usedEntriesToday =
        (entryUsageRow?.used ?? 0) + (ledgerRow?.deletedTranslatedEntries ?? 0);
      const limit = env.USER_DAILY_ENTRY_LIMIT;
      const remaining = Math.max(0, limit - usedEntriesToday);

      if (usedEntriesToday >= limit || (totalEntries > 0 && usedEntriesToday + totalEntries > limit)) {
        const message =
          totalEntries > 0 && remaining > 0
            ? `该模组包含 ${totalEntries.toLocaleString()} 条待翻译词条，超出你今日剩余词条额度（剩余 ${remaining.toLocaleString()} / ${limit.toLocaleString()} 条），请明日 00:00（UTC+8）后再试`
            : `你今日可翻译词条额度已用尽（${usedEntriesToday.toLocaleString()} / ${limit.toLocaleString()} 条），请明日 00:00（UTC+8）后再试`;
        throw new ArchiveSecurityError(ERROR_CODES.ENTRY_QUOTA_EXCEEDED, message);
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

    const metaJsonPayload = {
      mcVersionRaw: parsed.metadata?.mcVersionRaw ?? null,
      fallbackReasons: parsed.fallbackReasons,
      nestedJars: parsed.manifest.nestedJars,
      nonStandardLocalizationPaths: parsed.manifest.nonStandardLocalizationPaths,
      ...(hasValidBuiltin && builtin
        ? {
            builtinTranslation: {
              extracted: true,
              entryCount: builtin.entryCount,
              coverageRatio: builtin.coverageRatio,
              cjkCount: builtin.cjkCount,
              reason: builtin.reason,
            },
          }
        : {}),
    };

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
        metaJson: metaJsonPayload,
      })
      .onConflictDoUpdate({
        target: modVersions.sourceSha256,
        set: {
          displayName,
          mcVersion,
          langFormat,
          metaJson: metaJsonPayload,
        },
      })
      .returning({ id: modVersions.id });

    const modVersionId = versionRecord!.id;

    // Fast-path: valid built-in Chinese translation detected -> directly extract, package & finish
    if (hasValidBuiltin && builtin) {
      if (await monitor.checkNow()) {
        throw new TaskCancelledError();
      }

      const markedRows = await db
        .update(translationTasks)
        .set({
          modVersionId,
          uploadSha256: actualSha256,
          mode: "builtin_extract",
          progressDone: 0,
          progressTotal: builtin.entryCount,
          updatedAt: new Date(),
        })
        .where(and(eq(translationTasks.id, taskId), ne(translationTasks.status, "cancelled")))
        .returning({ id: translationTasks.id });

      if (markedRows.length === 0) {
        throw new TaskCancelledError();
      }

      const artifactId = await finalizeTranslationArtifact({
        taskId,
        modVersionId,
        modId,
        modName: displayName,
        modVersion,
        mcVersion,
        mcVersionRaw: parsed.metadata?.mcVersionRaw ?? null,
        targetLang: task.targetLang,
        langFormat,
        iconBytes: parsed.metadata?.iconBytes ?? null,
        tmpR2Key: task.tmpR2Key,
        createdByUserId: task.userId,
        abortSignal: monitor.signal,
        result: {
          namespaces: builtin.namespaces,
          sourceNamespaces: builtin.sourceNamespaces,
          totalEntries: builtin.entryCount,
          qualityStatus: "verified",
          qualityWarnings: [
            `该模组已内置有效的简体中文翻译（${builtin.reason}），本次已直接提取原版译文并打包为资源包，未使用 AI 翻译。`,
          ],
          usage: {
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
          },
          modelName: "builtin-zh-cn",
        },
      });

      log.info(
        {
          modId,
          loader,
          modVersion,
          mcVersion,
          artifactId,
          entryCount: builtin.entryCount,
          coverageRatio: builtin.coverageRatio,
        },
        "Valid built-in Chinese translation detected; extracted directly without AI",
      );
      return;
    }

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

    // Do not retry non-retryable security/archive/quota errors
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
