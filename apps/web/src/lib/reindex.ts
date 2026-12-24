import { asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  evaluateCrossFormatKeyCompatibility,
  isReliableModVersion,
} from "@mod-l10n/core";
import {
  getDb,
  mods,
  modVersions,
  translationArtifacts,
  translationTasks,
} from "@mod-l10n/db";
import { getR2Storage } from "@mod-l10n/storage";
import type { StoredLangBundle } from "./data";

export interface ReindexArtifactsOptions {
  /** Read R2 `langs/` JSON bundles to verify & sync entryCount, langFormat, and mcVersionRaw */
  verifyR2Bundles?: boolean;
  /** Invalidate cached ZIP packs (`pack_r2_key = null` + delete stale `packs/` objects) so downloads use latest pack format */
  invalidatePackCache?: boolean;
  /** Align cross-loader/MC duplicate artifacts sharing the same (modId, modVersion, langFormat, targetLang) */
  deduplicateByModVersion?: boolean;
}

export interface ReindexArtifactsReport {
  scannedArtifacts: number;
  normalizedVersions: number;
  alignedDisplayNames: number;
  backfilledCreators: number;
  deduplicatedGroups: number;
  deduplicatedReplicas: number;
  verifiedR2Bundles: number;
  syncedEntryCounts: number;
  missingLangFiles: number;
  invalidatedPackCaches: number;
  indexesEnsured: number;
  durationMs: number;
}

const CONCURRENCY = 6;

async function runInBatches<T>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    await Promise.all(slice.map(worker));
  }
}

function cleanDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function isBetterDisplayName(candidate: string, current: string, modIdLower: string): boolean {
  const cLower = candidate.toLowerCase();
  const curLower = current.toLowerCase();
  const candIsRawId = cLower === modIdLower && candidate === cLower;
  const curIsRawId = curLower === modIdLower && current === curLower;
  if (curIsRawId && !candIsRawId) return true;
  if (!curIsRawId && candIsRawId) return false;
  return false;
}

/**
 * Re-indexes all existing translated artifacts in place:
 * 1. Ensures latest PostgreSQL deduplication & plaza indexes exist.
 * 2. Normalizes modId, modVersion, and displayName across `mod_versions` and `mods`
 *    so plaza grouping and cross-loader/MC version reuse match cleanly.
 * 3. Optionally verifies R2 `langs/` JSON bundles and reconciles entryCount / langFormat / mcVersionRaw.
 * 4. Optionally aligns duplicate artifacts sharing the same (modId, modVersion, langFormat, targetLang)
 *    to the best canonical `langR2Key` while preserving each JAR's `source_sha256` for Layer-1 instant reuse.
 * 5. Optionally invalidates stale R2 `packs/` ZIP caches so subsequent downloads rebuild with latest pack format.
 * 6. Runs PostgreSQL `ANALYZE` on mod/artifact tables.
 */
export async function reindexAllArtifacts(
  options: ReindexArtifactsOptions = {},
): Promise<ReindexArtifactsReport> {
  const startedAt = Date.now();
  const verifyR2Bundles = options.verifyR2Bundles ?? true;
  const invalidatePackCache = options.invalidatePackCache ?? true;
  const deduplicateByModVersion = options.deduplicateByModVersion ?? true;

  const db = getDb();
  const storage = getR2Storage();

  const report: ReindexArtifactsReport = {
    scannedArtifacts: 0,
    normalizedVersions: 0,
    alignedDisplayNames: 0,
    backfilledCreators: 0,
    deduplicatedGroups: 0,
    deduplicatedReplicas: 0,
    verifiedR2Bundles: 0,
    syncedEntryCounts: 0,
    missingLangFiles: 0,
    invalidatedPackCaches: 0,
    indexesEnsured: 0,
    durationMs: 0,
  };

  // 1. Idempotently ensure latest columns & deduplication/listing indexes exist
  await db.execute(
    sql`ALTER TABLE "translation_artifacts" ADD COLUMN IF NOT EXISTS "created_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL`,
  );

  const indexStatements = [
    sql`CREATE INDEX IF NOT EXISTS "mod_versions_dedup_mod_version_idx" ON "mod_versions" ("mod_id", "mod_version", "lang_format")`,
    sql`CREATE INDEX IF NOT EXISTS "mod_versions_lower_mod_id_version_idx" ON "mod_versions" (lower("mod_id"), lower(btrim("mod_version")), "lang_format")`,
    sql`CREATE INDEX IF NOT EXISTS "mod_versions_lower_mod_id_ver_only_idx" ON "mod_versions" (lower("mod_id"), lower(btrim("mod_version")))`,
    sql`CREATE INDEX IF NOT EXISTS "mod_versions_dedup_meta_idx" ON "mod_versions" ("loader", "mod_id", "mod_version", "mc_version")`,
    sql`CREATE INDEX IF NOT EXISTS "translation_artifacts_public_created_idx" ON "translation_artifacts" ("is_public", "created_at")`,
    sql`CREATE INDEX IF NOT EXISTS "translation_artifacts_created_by_idx" ON "translation_artifacts" ("created_by_user_id")`,
  ];

  for (const stmt of indexStatements) {
    await db.execute(stmt);
    report.indexesEnsured += 1;
  }

  // 2. Load all existing artifacts joined with mod_versions and mods (newest first)
  const rows = await db
    .select({
      artifactId: translationArtifacts.id,
      createdByUserId: translationArtifacts.createdByUserId,
      modVersionId: modVersions.id,
      modRecordId: mods.id,
      modId: modVersions.modId,
      modVersion: modVersions.modVersion,
      mcVersion: modVersions.mcVersion,
      displayName: modVersions.displayName,
      modDisplayName: mods.displayName,
      langFormat: modVersions.langFormat,
      metaJson: modVersions.metaJson,
      targetLang: translationArtifacts.targetLang,
      langR2Key: translationArtifacts.langR2Key,
      packR2Key: translationArtifacts.packR2Key,
      entryCount: translationArtifacts.entryCount,
      qualityStatus: translationArtifacts.qualityStatus,
      qualityWarnings: translationArtifacts.qualityWarnings,
      isPublic: translationArtifacts.isPublic,
      createdAt: translationArtifacts.createdAt,
    })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
    .orderBy(desc(translationArtifacts.createdAt));

  report.scannedArtifacts = rows.length;

  // 2b. Backfill first contributor (`created_by_user_id`) for legacy artifacts missing it
  const missingCreatorArtifactIds = rows
    .filter((r) => !r.createdByUserId)
    .map((r) => r.artifactId);

  if (missingCreatorArtifactIds.length > 0) {
    const taskCreators = await db
      .select({
        artifactId: translationTasks.artifactId,
        userId: translationTasks.userId,
        status: translationTasks.status,
        createdAt: translationTasks.createdAt,
      })
      .from(translationTasks)
      .where(
        sql`${inArray(translationTasks.artifactId, missingCreatorArtifactIds)} AND ${isNotNull(translationTasks.userId)}`,
      )
      .orderBy(
        sql`CASE WHEN ${translationTasks.status} = 'completed' THEN 0 ELSE 1 END`,
        asc(translationTasks.createdAt),
      );

    const firstCreatorByArtifact = new Map<string, string>();
    for (const tc of taskCreators) {
      if (tc.artifactId && tc.userId && !firstCreatorByArtifact.has(tc.artifactId)) {
        firstCreatorByArtifact.set(tc.artifactId, tc.userId);
      }
    }

    await runInBatches([...firstCreatorByArtifact.entries()], CONCURRENCY, async ([artId, uid]) => {
      await db
        .update(translationArtifacts)
        .set({ createdByUserId: uid })
        .where(eq(translationArtifacts.id, artId));
      report.backfilledCreators += 1;
    });
  }

  // Determine canonical displayName per normalized modId (rows are newest-first)
  const canonicalNameByModId = new Map<string, string>();
  for (const r of rows) {
    const modIdKey = r.modId.trim().toLowerCase();
    const cleaned = cleanDisplayName(r.displayName);
    if (!cleaned) continue;
    const existing = canonicalNameByModId.get(modIdKey);
    if (!existing || isBetterDisplayName(cleaned, existing, modIdKey)) {
      canonicalNameByModId.set(modIdKey, cleaned);
    }
  }

  // Mutable working state per row so deduplication sees updated fields & loaded namespaces
  const state = rows.map((r) => ({
    ...r,
    missingLang: false,
    cachedNamespaces: null as Record<string, Record<string, string>> | null,
  }));

  // 3. Normalize metadata & optionally verify R2 langs/ bundles
  const updatedModRecords = new Set<string>();
  const stalePackKeys = new Set<string>();

  await runInBatches(state, CONCURRENCY, async (item) => {
    const trimmedModId = item.modId.trim();
    const trimmedModVersion = item.modVersion.trim();
    const modIdLower = trimmedModId.toLowerCase();
    const canonicalDisplay =
      canonicalNameByModId.get(modIdLower) ?? cleanDisplayName(item.displayName);

    let nextLangFormat = item.langFormat === "lang" ? "lang" : "json";
    let nextMetaJson = { ...(item.metaJson ?? {}) };
    let metaChanged = false;
    let nextEntryCount = item.entryCount;

    if (verifyR2Bundles) {
      try {
        const rawJson = await storage.getObjectText(item.langR2Key);
        const bundle = JSON.parse(rawJson) as StoredLangBundle;
        item.cachedNamespaces = bundle.namespaces ?? bundle.sourceNamespaces ?? null;
        report.verifiedR2Bundles += 1;

        const actualCount = Object.values(bundle.namespaces ?? {}).reduce(
          (sum, ns) => sum + Object.keys(ns ?? {}).length,
          0,
        );
        if (actualCount > 0 && actualCount !== item.entryCount) {
          nextEntryCount = actualCount;
          report.syncedEntryCounts += 1;
        }
        if (
          (bundle.langFormat === "lang" || bundle.langFormat === "json") &&
          bundle.langFormat !== nextLangFormat
        ) {
          nextLangFormat = bundle.langFormat;
        }
        if (bundle.mcVersionRaw && !nextMetaJson.mcVersionRaw) {
          nextMetaJson = { ...nextMetaJson, mcVersionRaw: bundle.mcVersionRaw };
          metaChanged = true;
        }
      } catch {
        item.missingLang = true;
        report.missingLangFiles += 1;
      }
    }

    const displayNameChanged = canonicalDisplay !== item.displayName;
    const versionFieldsChanged =
      trimmedModId !== item.modId ||
      trimmedModVersion !== item.modVersion ||
      displayNameChanged ||
      nextLangFormat !== item.langFormat ||
      metaChanged;

    if (versionFieldsChanged) {
      await db
        .update(modVersions)
        .set({
          modId: trimmedModId,
          modVersion: trimmedModVersion,
          displayName: canonicalDisplay,
          langFormat: nextLangFormat,
          metaJson: nextMetaJson,
        })
        .where(eq(modVersions.id, item.modVersionId));

      report.normalizedVersions += 1;
      if (displayNameChanged) {
        report.alignedDisplayNames += 1;
      }

      item.modId = trimmedModId;
      item.modVersion = trimmedModVersion;
      item.displayName = canonicalDisplay;
      item.langFormat = nextLangFormat;
      item.metaJson = nextMetaJson;
    }

    if (
      canonicalDisplay !== item.modDisplayName &&
      !updatedModRecords.has(item.modRecordId)
    ) {
      updatedModRecords.add(item.modRecordId);
      await db
        .update(mods)
        .set({
          displayName: canonicalDisplay,
          updatedAt: new Date(),
        })
        .where(eq(mods.id, item.modRecordId));
    }

    const shouldInvalidatePack = invalidatePackCache && Boolean(item.packR2Key);
    if (shouldInvalidatePack && item.packR2Key) {
      stalePackKeys.add(item.packR2Key);
    }

    if (nextEntryCount !== item.entryCount || shouldInvalidatePack) {
      await db
        .update(translationArtifacts)
        .set({
          entryCount: nextEntryCount,
          ...(shouldInvalidatePack ? { packR2Key: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(translationArtifacts.id, item.artifactId));

      item.entryCount = nextEntryCount;
      if (shouldInvalidatePack) {
        item.packR2Key = null;
        report.invalidatedPackCaches += 1;
      }
    }
  });

  // 4. Align duplicate cross-loader / cross-MC / cross-format artifacts sharing the same mod version
  if (deduplicateByModVersion) {
    const loadNamespaces = async (
      item: (typeof state)[number],
    ): Promise<Record<string, Record<string, string>> | null> => {
      if (item.cachedNamespaces) return item.cachedNamespaces;
      if (item.missingLang) return null;
      try {
        const rawJson = await storage.getObjectText(item.langR2Key);
        const bundle = JSON.parse(rawJson) as StoredLangBundle;
        item.cachedNamespaces = bundle.namespaces ?? bundle.sourceNamespaces ?? null;
        return item.cachedNamespaces;
      } catch {
        item.missingLang = true;
        return null;
      }
    };

    const groups = new Map<string, typeof state>();
    for (const item of state) {
      if (!isReliableModVersion(item.modVersion)) continue;
      const key = `${item.modId.toLowerCase()}::${item.modVersion.toLowerCase()}::${item.targetLang.toLowerCase()}`;
      const list = groups.get(key);
      if (list) {
        list.push(item);
      } else {
        groups.set(key, [item]);
      }
    }

    for (const group of groups.values()) {
      if (group.length <= 1) continue;

      // Pick best canonical artifact: intact R2 lang -> public -> highest entryCount -> newest
      const sorted = [...group].sort((a, b) => {
        if (a.missingLang !== b.missingLang) return a.missingLang ? 1 : -1;
        if (a.isPublic !== b.isPublic) return a.isPublic ? -1 : 1;
        if (b.entryCount !== a.entryCount) return b.entryCount - a.entryCount;
        return b.createdAt.getTime() - a.createdAt.getTime();
      });

      const canonical = sorted[0]!;
      if (canonical.missingLang) continue;

      let groupHadReplicaChanges = false;

      for (const replica of sorted.slice(1)) {
        // When formats differ (.lang vs .json), verify key overlap (>= 85%) before merging
        // so unrelated major rewrites that share a version string (e.g. 1.0.0) stay separate.
        if (replica.langFormat !== canonical.langFormat) {
          const [canonicalNs, replicaNs] = await Promise.all([
            loadNamespaces(canonical),
            loadNamespaces(replica),
          ]);
          if (!canonicalNs || !replicaNs) continue;

          const check = evaluateCrossFormatKeyCompatibility({
            incomingNamespaces: replicaNs,
            existingNamespaces: canonicalNs,
          });
          if (!check.compatible) continue;
        }

        const needsSync =
          replica.langR2Key !== canonical.langR2Key ||
          replica.entryCount !== canonical.entryCount ||
          replica.qualityStatus !== canonical.qualityStatus ||
          replica.isPublic;

        if (!needsSync) continue;

        if (replica.packR2Key) {
          stalePackKeys.add(replica.packR2Key);
        }

        // Keep the replica row & mod_version intact so its source_sha256 still hits Layer-1 instant reuse,
        // while aligning its langR2Key to the best canonical translation and hiding duplicate plaza listing.
        await db
          .update(translationArtifacts)
          .set({
            langR2Key: canonical.langR2Key,
            packR2Key: null,
            entryCount: canonical.entryCount,
            qualityStatus: canonical.qualityStatus,
            qualityWarnings: canonical.qualityWarnings,
            isPublic: false,
            updatedAt: new Date(),
          })
          .where(eq(translationArtifacts.id, replica.artifactId));

        groupHadReplicaChanges = true;
        report.deduplicatedReplicas += 1;
      }

      if (groupHadReplicaChanges) {
        report.deduplicatedGroups += 1;
      }
    }
  }

  // 5. Clean up invalidated R2 packs/ cache objects in background batches (best-effort)
  if (stalePackKeys.size > 0) {
    await runInBatches([...stalePackKeys], CONCURRENCY, async (key) => {
      await storage.deleteObject(key).catch(() => {});
    });
  }

  // 6. Refresh PostgreSQL planner statistics
  await db.execute(sql`ANALYZE "mod_versions"`);
  await db.execute(sql`ANALYZE "mods"`);
  await db.execute(sql`ANALYZE "translation_artifacts"`);

  report.durationMs = Date.now() - startedAt;
  return report;
}
