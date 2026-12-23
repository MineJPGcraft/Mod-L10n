import { and, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { getDb, translationArtifacts, translationTasks } from "@mod-l10n/db";
import { ERROR_CODES, getEnv, QUEUE_NAMES } from "@mod-l10n/shared";
import { getR2Storage, R2_PREFIXES } from "@mod-l10n/storage";
import { logger } from "../logger";

/**
 * Periodic maintenance job (Cron):
 * 1. Deletes stale R2 objects under `tmp/` older than CLEANUP_TMP_HOURS.
 * 2. Marks abandoned/zombie active tasks older than CLEANUP_STALE_TASK_MINUTES as failed.
 * 3. Evicts cold cached `.zip` packs under `packs/` (keeping durable `langs/` JSON for instant rebuild).
 */
export async function runCleanupJob(jobId?: string): Promise<void> {
  const log = logger.child({ jobId, queue: QUEUE_NAMES.SYSTEM_CLEANUP });
  const env = getEnv();
  const db = getDb();
  const storage = getR2Storage();

  // 1. Clean expired tmp/ uploads in R2
  const tmpCutoff = new Date(Date.now() - env.CLEANUP_TMP_HOURS * 3600 * 1000);
  let deletedTmpObjects = 0;
  try {
    deletedTmpObjects = await storage.deletePrefixOlderThan(`${R2_PREFIXES.TMP}/`, tmpCutoff);
  } catch (err) {
    log.warn({ err }, "Failed to sweep R2 tmp/ prefix");
  }

  // 2. Reap zombie active tasks stuck longer than threshold
  const staleCutoff = new Date(Date.now() - env.CLEANUP_STALE_TASK_MINUTES * 60 * 1000);
  const reapedTasks = await db
    .update(translationTasks)
    .set({
      status: "failed",
      errorCode: ERROR_CODES.INTERNAL_ERROR,
      errorDetail: "任务长时间无响应，已被系统定时巡检回收，请重新上传重试",
      updatedAt: new Date(),
    })
    .where(
      and(
        inArray(translationTasks.status, [
          "awaiting_upload",
          "queued_parse",
          "parsing",
          "queued_translate",
          "translating",
          "packaging",
        ]),
        lt(translationTasks.updatedAt, staleCutoff),
      ),
    )
    .returning({ id: translationTasks.id });

  // 3. Evict cold packs/ objects while preserving langs/ for instant on-demand re-packaging
  const packCutoff = new Date(Date.now() - env.CLEANUP_PACK_INACTIVE_DAYS * 86400 * 1000);
  const coldArtifacts = await db
    .select({
      id: translationArtifacts.id,
      packR2Key: translationArtifacts.packR2Key,
    })
    .from(translationArtifacts)
    .where(
      and(
        isNotNull(translationArtifacts.packR2Key),
        or(
          lt(translationArtifacts.lastDownloadedAt, packCutoff),
          and(
            sql`${translationArtifacts.lastDownloadedAt} IS NULL`,
            lt(translationArtifacts.createdAt, packCutoff),
          ),
        ),
      ),
    )
    .limit(200);

  let evictedPacks = 0;
  for (const artifact of coldArtifacts) {
    if (!artifact.packR2Key) continue;
    try {
      await storage.deleteObject(artifact.packR2Key);
      await db
        .update(translationArtifacts)
        .set({ packR2Key: null, updatedAt: new Date() })
        .where(sql`${translationArtifacts.id} = ${artifact.id}`);
      evictedPacks += 1;
    } catch (err) {
      log.warn({ err, artifactId: artifact.id }, "Failed to evict cold pack");
    }
  }

  log.info(
    {
      deletedTmpObjects,
      reapedTaskCount: reapedTasks.length,
      evictedPacks,
    },
    "Cleanup cycle finished",
  );
}
