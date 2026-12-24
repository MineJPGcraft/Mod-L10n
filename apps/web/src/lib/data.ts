import { and, asc, desc, eq, ilike, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import {
  buildResourcePackZip,
  resolvePackFormatRange,
  type LangFormat,
} from "@mod-l10n/core";
import {
  getDb,
  mods,
  modVersions,
  translationArtifacts,
  translationTasks,
} from "@mod-l10n/db";
import {
  ARTIFACT_WITHDRAW_WINDOW_MINUTES,
  compareMcVersionsDesc,
  normalizeModGroupKey,
  normalizeModVersionKey,
  sortLoaders,
  type ModLoader,
  type ModVersionArtifact,
  type PlazaItem,
  type PlazaModGroup,
  type PlazaQuery,
  type QualityStatus,
  type TaskMode,
  type TaskSnapshot,
  type TaskStatus,
} from "@mod-l10n/shared";
import { buildArtifactPackKey, getR2Storage } from "@mod-l10n/storage";

const modGroupKeySql = sql<string>`lower(btrim(regexp_replace(${modVersions.displayName}, '\\s+', ' ', 'g')))`;

export interface ModGroupDetail {
  groupKey: string;
  displayName: string;
  modIds: string[];
  description: string | null;
  loaders: ModLoader[];
  mcVersions: string[];
  totalDownloads: number;
  maxEntryCount: number;
  versions: ModVersionArtifact[];
}

export interface StoredLangBundle {
  version: 1;
  modId: string;
  modName: string;
  modVersion: string;
  mcVersion: string;
  mcVersionRaw?: string | null;
  targetLang: string;
  langFormat: LangFormat;
  sourceNamespaces: Record<string, Record<string, string>>;
  namespaces: Record<string, Record<string, string>>;
}

export async function queryPlazaArtifacts(query: PlazaQuery): Promise<{
  items: PlazaItem[];
  total: number;
  page: number;
  pageSize: number;
  dbUnavailable?: boolean;
}> {
  try {
    const db = getDb();
    const conditions = [eq(translationArtifacts.isPublic, true)];

    if (query.loader && query.loader !== "all") {
      conditions.push(eq(modVersions.loader, query.loader));
    }
    if (query.mcVersion) {
      conditions.push(ilike(modVersions.mcVersion, `%${query.mcVersion}%`));
    }
    if (query.q) {
      const pattern = `%${query.q}%`;
      conditions.push(
        or(
          ilike(modVersions.displayName, pattern),
          ilike(modVersions.modId, pattern),
          ilike(mods.description, pattern),
        )!,
      );
    }

    const whereClause = and(...conditions);

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
      .where(whereClause);

    const rows = await db
      .select({
        artifactId: translationArtifacts.id,
        modId: modVersions.modId,
        displayName: modVersions.displayName,
        description: mods.description,
        loader: modVersions.loader,
        modVersion: modVersions.modVersion,
        mcVersion: modVersions.mcVersion,
        targetLang: translationArtifacts.targetLang,
        entryCount: translationArtifacts.entryCount,
        qualityStatus: translationArtifacts.qualityStatus,
        downloadCount: translationArtifacts.downloadCount,
        createdAt: translationArtifacts.createdAt,
      })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
      .where(whereClause)
      .orderBy(desc(translationArtifacts.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    return {
      items: rows.map((r) => ({
        artifactId: r.artifactId,
        modId: r.modId,
        displayName: r.displayName,
        description: r.description,
        loader: r.loader as ModLoader,
        modVersion: r.modVersion,
        mcVersion: r.mcVersion,
        targetLang: r.targetLang,
        entryCount: r.entryCount,
        qualityStatus: r.qualityStatus as QualityStatus,
        downloadCount: r.downloadCount,
        createdAt: r.createdAt.toISOString(),
      })),
      total: countRow?.count ?? 0,
      page: query.page,
      pageSize: query.pageSize,
    };
  } catch {
    return {
      items: [],
      total: 0,
      page: query.page,
      pageSize: query.pageSize,
      dbUnavailable: true,
    };
  }
}

export async function queryPlazaModGroups(query: PlazaQuery): Promise<{
  items: PlazaModGroup[];
  total: number;
  page: number;
  pageSize: number;
  dbUnavailable?: boolean;
}> {
  try {
    const db = getDb();
    const conditions = [eq(translationArtifacts.isPublic, true)];

    if (query.loader && query.loader !== "all") {
      conditions.push(eq(modVersions.loader, query.loader));
    }
    if (query.mcVersion) {
      conditions.push(ilike(modVersions.mcVersion, `%${query.mcVersion}%`));
    }
    if (query.q) {
      const pattern = `%${query.q}%`;
      conditions.push(
        or(
          ilike(modVersions.displayName, pattern),
          ilike(modVersions.modId, pattern),
          ilike(mods.description, pattern),
        )!,
      );
    }

    const whereClause = and(...conditions);

    const [countRow] = await db
      .select({
        count: sql<number>`count(distinct ${modGroupKeySql})::int`,
      })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
      .where(whereClause);

    const total = countRow?.count ?? 0;
    if (total === 0) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }

    const pagedGroupRows = await db
      .select({
        groupKey: modGroupKeySql,
        latestCreatedAt: sql<Date>`max(${translationArtifacts.createdAt})`,
      })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
      .where(whereClause)
      .groupBy(modGroupKeySql)
      .orderBy(desc(sql`max(${translationArtifacts.createdAt})`), modGroupKeySql)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const groupKeys = pagedGroupRows.map((r) => r.groupKey);
    if (groupKeys.length === 0) {
      return { items: [], total, page: query.page, pageSize: query.pageSize };
    }

    const detailRows = await db
      .select({
        groupKey: modGroupKeySql,
        artifactId: translationArtifacts.id,
        modId: modVersions.modId,
        displayName: modVersions.displayName,
        description: mods.description,
        loader: modVersions.loader,
        modVersion: modVersions.modVersion,
        mcVersion: modVersions.mcVersion,
        entryCount: translationArtifacts.entryCount,
        downloadCount: translationArtifacts.downloadCount,
        createdAt: translationArtifacts.createdAt,
      })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
      .where(and(whereClause, inArray(modGroupKeySql, groupKeys)))
      .orderBy(desc(translationArtifacts.createdAt));

    const grouped = new Map<string, typeof detailRows>();
    for (const row of detailRows) {
      const list = grouped.get(row.groupKey);
      if (list) {
        list.push(row);
      } else {
        grouped.set(row.groupKey, [row]);
      }
    }

    const items: PlazaModGroup[] = [];
    for (const key of groupKeys) {
      const rows = grouped.get(key);
      if (!rows || rows.length === 0) continue;

      const latest = rows[0]!;
      const description =
        rows.find((r) => r.description && r.description.trim().length > 0)?.description ?? null;
      const modIds = [...new Set(rows.map((r) => r.modId))];
      const loaders = sortLoaders(rows.map((r) => r.loader as ModLoader));
      const mcVersions = [...new Set(rows.map((r) => r.mcVersion))].sort(compareMcVersionsDesc);
      const distinctModVersions = new Set(rows.map((r) => normalizeModVersionKey(r.modVersion)));
      const maxEntryCount = rows.reduce((max, r) => Math.max(max, r.entryCount), 0);
      const totalDownloads = rows.reduce((sum, r) => sum + r.downloadCount, 0);

      items.push({
        groupKey: key,
        displayName: latest.displayName.trim(),
        modIds,
        description,
        loaders,
        mcVersions,
        versionCount: distinctModVersions.size,
        latestModVersion: latest.modVersion,
        latestArtifactId: latest.artifactId,
        maxEntryCount,
        totalDownloads,
        latestCreatedAt: latest.createdAt.toISOString(),
      });
    }

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  } catch {
    return {
      items: [],
      total: 0,
      page: query.page,
      pageSize: query.pageSize,
      dbUnavailable: true,
    };
  }
}

export async function getModGroupDetail(rawGroupKey: string): Promise<ModGroupDetail | null> {
  const normalizedKey = normalizeModGroupKey(rawGroupKey);
  if (!normalizedKey) return null;

  const db = getDb();

  const fetchByGroupKey = async (key: string) =>
    db
      .select({
        artifact: translationArtifacts,
        version: modVersions,
        mod: mods,
      })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
      .where(and(eq(translationArtifacts.isPublic, true), eq(modGroupKeySql, key)))
      .orderBy(desc(translationArtifacts.createdAt));

  let resolvedGroupKey = normalizedKey;
  let rows = await fetchByGroupKey(normalizedKey);

  // Fallback: allow linking by modId (e.g. /mods/sodium) if display name differs
  if (rows.length === 0) {
    const [byModId] = await db
      .select({ groupKey: modGroupKeySql })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .where(
        and(
          eq(translationArtifacts.isPublic, true),
          eq(sql`lower(${modVersions.modId})`, normalizedKey),
        ),
      )
      .orderBy(desc(translationArtifacts.createdAt))
      .limit(1);

    if (byModId?.groupKey) {
      resolvedGroupKey = byModId.groupKey;
      rows = await fetchByGroupKey(resolvedGroupKey);
    }
  }

  if (rows.length === 0) return null;

  const latest = rows[0]!;
  const description =
    rows.find((r) => r.mod.description && r.mod.description.trim().length > 0)?.mod.description ??
    null;

  const rawVersions: ModVersionArtifact[] = rows.map((r) => {
    const meta = r.version.metaJson as {
      mcVersionRaw?: string | null;
      builtinTranslation?: { extracted?: boolean };
    } | null;

    return {
      artifactId: r.artifact.id,
      modId: r.version.modId,
      displayName: r.version.displayName.trim(),
      loader: r.version.loader as ModLoader,
      modVersion: r.version.modVersion,
      mcVersion: r.version.mcVersion,
      mcVersionRaw: meta?.mcVersionRaw ?? null,
      langFormat: (r.version.langFormat === "lang" ? "lang" : "json") as "lang" | "json",
      targetLang: r.artifact.targetLang,
      entryCount: r.artifact.entryCount,
      qualityStatus: r.artifact.qualityStatus as QualityStatus,
      qualityWarnings: r.artifact.qualityWarnings,
      isBuiltinExtracted: Boolean(meta?.builtinTranslation?.extracted),
      downloadCount: r.artifact.downloadCount,
      createdAt: r.artifact.createdAt.toISOString(),
    };
  });

  // Deduplicate legacy cross-loader / cross-MC uploads that share the same modVersion
  const byModVersion = new Map<string, ModVersionArtifact>();
  for (const item of rawVersions) {
    const verKey = normalizeModVersionKey(item.modVersion);
    const existing = byModVersion.get(verKey);
    if (!existing) {
      byModVersion.set(verKey, { ...item });
    } else {
      const mergedDownloads = existing.downloadCount + item.downloadCount;
      // Prefer the entry with more translated entries (rows are already ordered newest-first)
      if (item.entryCount > existing.entryCount) {
        byModVersion.set(verKey, { ...item, downloadCount: mergedDownloads });
      } else {
        existing.downloadCount = mergedDownloads;
      }
    }
  }

  const versions = [...byModVersion.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  return {
    groupKey: resolvedGroupKey,
    displayName: latest.version.displayName.trim(),
    modIds: [...new Set(rawVersions.map((v) => v.modId))],
    description,
    loaders: sortLoaders(rawVersions.map((v) => v.loader)),
    mcVersions: [...new Set(rawVersions.map((v) => v.mcVersion))].sort(compareMcVersionsDesc),
    totalDownloads: rawVersions.reduce((sum, v) => sum + v.downloadCount, 0),
    maxEntryCount: rawVersions.reduce((max, v) => Math.max(max, v.entryCount), 0),
    versions,
  };
}

export async function getPlazaStats(): Promise<{
  totalMods: number;
  totalArtifacts: number;
  totalEntries: number;
  totalDownloads: number;
}> {
  try {
    const db = getDb();
    const [row] = await db
      .select({
        totalMods: sql<number>`count(distinct ${modGroupKeySql})::int`,
        totalArtifacts: sql<number>`count(*)::int`,
        totalEntries: sql<number>`coalesce(sum(${translationArtifacts.entryCount}), 0)::int`,
        totalDownloads: sql<number>`coalesce(sum(${translationArtifacts.downloadCount}), 0)::int`,
      })
      .from(translationArtifacts)
      .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
      .where(eq(translationArtifacts.isPublic, true));
    return {
      totalMods: row?.totalMods ?? 0,
      totalArtifacts: row?.totalArtifacts ?? 0,
      totalEntries: row?.totalEntries ?? 0,
      totalDownloads: row?.totalDownloads ?? 0,
    };
  } catch {
    return { totalMods: 0, totalArtifacts: 0, totalEntries: 0, totalDownloads: 0 };
  }
}

export async function getTaskSnapshot(taskId: string): Promise<TaskSnapshot | null> {
  const db = getDb();
  const [row] = await db
    .select({
      task: translationTasks,
      version: modVersions,
    })
    .from(translationTasks)
    .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id))
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!row) return null;

  return {
    id: row.task.id,
    status: row.task.status as TaskStatus,
    mode: row.task.mode as TaskMode,
    fileName: row.task.fileName,
    uploadSha256: row.task.uploadSha256,
    progressDone: row.task.progressDone,
    progressTotal: row.task.progressTotal,
    tokenUsed: row.task.tokenUsed,
    promptTokens: row.task.promptTokens,
    completionTokens: row.task.completionTokens,
    modelName: row.task.modelName,
    errorCode: row.task.errorCode,
    errorDetail: row.task.errorDetail,
    userNotes: row.task.userPrompt ?? null,
    attempt: row.task.attempt,
    artifactId: row.task.artifactId,
    modInfo: row.version
      ? {
          modId: row.version.modId,
          displayName: row.version.displayName,
          loader: row.version.loader as ModLoader,
          modVersion: row.version.modVersion,
          mcVersion: row.version.mcVersion,
        }
      : null,
    createdAt: row.task.createdAt.toISOString(),
    updatedAt: row.task.updatedAt.toISOString(),
  };
}

export async function getTaskOwnershipInfo(taskId: string): Promise<{
  userId: string | null;
  status: TaskStatus;
  artifactId: string | null;
} | null> {
  const db = getDb();
  const [row] = await db
    .select({
      userId: translationTasks.userId,
      status: translationTasks.status,
      artifactId: translationTasks.artifactId,
    })
    .from(translationTasks)
    .where(eq(translationTasks.id, taskId))
    .limit(1);

  if (!row) return null;
  return {
    userId: row.userId,
    status: row.status as TaskStatus,
    artifactId: row.artifactId,
  };
}

export interface ArtifactWithdrawEligibility {
  canWithdraw: boolean;
  remainingMinutes: number | null;
  reason: string | null;
  /** True when an admin is deleting past the normal 30-min window or despite other-user reuse */
  isAdminOverride?: boolean;
  /** Red caution text displayed to admins when exercising override privilege */
  adminWarning?: string | null;
}

const WITHDRAW_WINDOW_MS = ARTIFACT_WITHDRAW_WINDOW_MINUTES * 60 * 1000;

function buildAdminOverrideWarning(flags: {
  notOwner: boolean;
  reusedByOthers: boolean;
  expired: boolean;
}): string {
  const parts: string[] = [];
  if (flags.notOwner) parts.push("非本人首次贡献");
  if (flags.reusedByOthers) parts.push("已有其他玩家复用");
  if (flags.expired) parts.push(`已超过普通用户 ${ARTIFACT_WITHDRAW_WINDOW_MINUTES} 分钟撤回期`);
  return `管理员特权：该成品${parts.join("、")}，勾选删除将从资源广场移除，请谨慎操作。`;
}

/**
 * Evaluates whether a user is allowed to withdraw & delete a generated public artifact
 * when deleting their own task (Model A: short time window + no reuse by other users,
 * with no download-count restriction). Admins retain override capability with an explicit warning.
 */
export async function evaluateArtifactWithdrawEligibility(params: {
  artifactId: string;
  taskId: string;
  userId: string | null;
  isAdmin: boolean;
}): Promise<ArtifactWithdrawEligibility> {
  const db = getDb();
  const [artifact] = await db
    .select({
      id: translationArtifacts.id,
      createdByUserId: translationArtifacts.createdByUserId,
      createdAt: translationArtifacts.createdAt,
    })
    .from(translationArtifacts)
    .where(eq(translationArtifacts.id, params.artifactId))
    .limit(1);

  if (!artifact) {
    return { canWithdraw: false, remainingMinutes: null, reason: "对应成品已不存在" };
  }

  let notOwner = false;
  if (artifact.createdByUserId) {
    if (!params.userId || artifact.createdByUserId !== params.userId) {
      notOwner = true;
    }
  } else {
    const [earliestCompleted] = await db
      .select({ id: translationTasks.id, userId: translationTasks.userId })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.artifactId, artifact.id),
          eq(translationTasks.status, "completed"),
        ),
      )
      .orderBy(asc(translationTasks.createdAt))
      .limit(1);

    if (
      !earliestCompleted ||
      earliestCompleted.id !== params.taskId ||
      (earliestCompleted.userId && earliestCompleted.userId !== params.userId)
    ) {
      notOwner = true;
    }
  }

  let reusedByOthers = false;
  if (params.userId) {
    const [otherUserTask] = await db
      .select({ id: translationTasks.id })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.artifactId, artifact.id),
          isNotNull(translationTasks.userId),
          ne(translationTasks.userId, params.userId),
        ),
      )
      .limit(1);
    reusedByOthers = Boolean(otherUserTask);
  }

  const elapsedMs = Date.now() - artifact.createdAt.getTime();
  const expired = elapsedMs > WITHDRAW_WINDOW_MS;

  if (notOwner || reusedByOthers || expired) {
    if (params.isAdmin) {
      return {
        canWithdraw: true,
        remainingMinutes: expired ? 0 : Math.max(1, Math.ceil((WITHDRAW_WINDOW_MS - elapsedMs) / (60 * 1000))),
        reason: null,
        isAdminOverride: true,
        adminWarning: buildAdminOverrideWarning({ notOwner, reusedByOthers, expired }),
      };
    }

    if (notOwner) {
      return {
        canWithdraw: false,
        remainingMinutes: null,
        reason: "仅首次贡献该汉化包的用户可在撤回期内删除成品",
      };
    }
    if (reusedByOthers) {
      return {
        canWithdraw: false,
        remainingMinutes: null,
        reason: "已有其他玩家复用该汉化包，成品已归入社区公共库；仅可删除你的个人任务记录",
      };
    }
    return {
      canWithdraw: false,
      remainingMinutes: 0,
      reason: `已超过生成后 ${ARTIFACT_WITHDRAW_WINDOW_MINUTES} 分钟撤回期，成品已归入社区公共库；仅可删除你的个人任务记录`,
    };
  }

  const remainingMinutes = Math.max(
    1,
    Math.ceil((WITHDRAW_WINDOW_MS - elapsedMs) / (60 * 1000)),
  );
  return {
    canWithdraw: true,
    remainingMinutes,
    reason: null,
    isAdminOverride: false,
    adminWarning: null,
  };
}

/**
 * Batch-computes withdraw eligibility for a list of artifacts on the `/tasks` page.
 */
export async function getArtifactWithdrawEligibilityMap(params: {
  tasks: Array<{ id: string; status: string; artifactId: string | null }>;
  userId: string;
  isAdmin: boolean;
}): Promise<Map<string, ArtifactWithdrawEligibility>> {
  const result = new Map<string, ArtifactWithdrawEligibility>();
  const completedArtifactIds = [
    ...new Set(
      params.tasks
        .filter((t) => t.status === "completed" && t.artifactId)
        .map((t) => t.artifactId!),
    ),
  ];

  if (completedArtifactIds.length === 0) return result;

  const db = getDb();
  const [artifactRows, otherUserRows] = await Promise.all([
    db
      .select({
        id: translationArtifacts.id,
        createdByUserId: translationArtifacts.createdByUserId,
        createdAt: translationArtifacts.createdAt,
      })
      .from(translationArtifacts)
      .where(inArray(translationArtifacts.id, completedArtifactIds)),
    db
      .select({
        artifactId: translationTasks.artifactId,
      })
      .from(translationTasks)
      .where(
        and(
          inArray(translationTasks.artifactId, completedArtifactIds),
          isNotNull(translationTasks.userId),
          ne(translationTasks.userId, params.userId),
        ),
      ),
  ]);

  const reusedByOthersSet = new Set(
    otherUserRows.map((r) => r.artifactId).filter((x): x is string => Boolean(x)),
  );
  const now = Date.now();

  for (const art of artifactRows) {
    const notOwner = Boolean(art.createdByUserId && art.createdByUserId !== params.userId);
    const reusedByOthers = reusedByOthersSet.has(art.id);
    const elapsedMs = now - art.createdAt.getTime();
    const expired = elapsedMs > WITHDRAW_WINDOW_MS;

    if (notOwner || reusedByOthers || expired) {
      if (params.isAdmin) {
        result.set(art.id, {
          canWithdraw: true,
          remainingMinutes: expired
            ? 0
            : Math.max(1, Math.ceil((WITHDRAW_WINDOW_MS - elapsedMs) / (60 * 1000))),
          reason: null,
          isAdminOverride: true,
          adminWarning: buildAdminOverrideWarning({ notOwner, reusedByOthers, expired }),
        });
        continue;
      }

      if (notOwner) {
        result.set(art.id, {
          canWithdraw: false,
          remainingMinutes: null,
          reason: "该成品由其他用户首次贡献，仅可删除你的个人任务记录",
        });
      } else if (reusedByOthers) {
        result.set(art.id, {
          canWithdraw: false,
          remainingMinutes: null,
          reason: "已有其他玩家复用该汉化包，成品已归入社区公共库；仅可删除你的个人任务记录",
        });
      } else {
        result.set(art.id, {
          canWithdraw: false,
          remainingMinutes: 0,
          reason: `已超过生成后 ${ARTIFACT_WITHDRAW_WINDOW_MINUTES} 分钟撤回期，成品已归入社区公共库；仅可删除你的个人任务记录`,
        });
      }
      continue;
    }

    const remainingMinutes = Math.max(
      1,
      Math.ceil((WITHDRAW_WINDOW_MS - elapsedMs) / (60 * 1000)),
    );
    result.set(art.id, {
      canWithdraw: true,
      remainingMinutes,
      reason: null,
      isAdminOverride: false,
      adminWarning: null,
    });
  }

  return result;
}

export async function getArtifactDetail(artifactId: string) {
  const db = getDb();
  const [row] = await db
    .select({
      artifact: translationArtifacts,
      version: modVersions,
      mod: mods,
    })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
    .where(eq(translationArtifacts.id, artifactId))
    .limit(1);

  return row ?? null;
}

/**
 * Ensures the downloadable `.zip` resource pack exists in R2 `packs/`.
 * If it was evicted by R2 lifecycle or cleanup cron, transparently rebuilds it
 * in milliseconds from the durable `langs/` JSON bundle and uploads it back to R2.
 */
export async function ensureArtifactPackDownloadUrl(artifactId: string): Promise<{
  downloadUrl: string;
  fileName: string;
  rebuilt: boolean;
}> {
  const detail = await getArtifactDetail(artifactId);
  if (!detail) {
    throw new Error("未找到对应的翻译成品");
  }

  const db = getDb();
  const storage = getR2Storage();
  let packKey = detail.artifact.packR2Key;
  let rebuilt = false;

  const needsRebuild =
    !packKey || !(await storage.objectExists(packKey).then((r) => r.exists).catch(() => false));

  if (needsRebuild) {
    const rawJson = await storage.getObjectText(detail.artifact.langR2Key);
    const bundle = JSON.parse(rawJson) as StoredLangBundle;
    const versionMeta = detail.version.metaJson as { mcVersionRaw?: string | null } | null;

    const { zipBytes } = buildResourcePackZip({
      modName: detail.version.displayName,
      modVersion: detail.version.modVersion,
      mcVersion: detail.version.mcVersion,
      mcVersionRaw: bundle.mcVersionRaw ?? versionMeta?.mcVersionRaw ?? null,
      targetLang: detail.artifact.targetLang,
      namespaces: bundle.namespaces,
      langFormat: detail.version.langFormat === "lang" ? "lang" : "json",
    });

    packKey = buildArtifactPackKey(artifactId);
    await storage.putObject({
      key: packKey,
      body: zipBytes,
      contentType: "application/zip",
    });
    rebuilt = true;
  }

  await db
    .update(translationArtifacts)
    .set({
      packR2Key: packKey,
      downloadCount: sql`${translationArtifacts.downloadCount} + 1`,
      lastDownloadedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(translationArtifacts.id, artifactId));

  const safeModId = detail.version.modId.replace(/[^a-z0-9_.-]/gi, "_");
  const safeVer = detail.version.modVersion.replace(/[^a-z0-9_.-]/gi, "_");
  const fileName = `${safeModId}-${safeVer}-${detail.artifact.targetLang}-pack.zip`;

  const { url } = await storage.createPresignedDownloadUrl({
    key: packKey!,
    downloadFileName: fileName,
  });

  return { downloadUrl: url, fileName, rebuilt };
}

export type ArtifactDownloadResult =
  | {
      kind: "redirect";
      downloadUrl: string;
      fileName: string;
      rebuilt: boolean;
    }
  | {
      kind: "buffer";
      zipBytes: Uint8Array;
      fileName: string;
      targetMcVersion: string;
    };

/**
 * Resolves a downloadable resource pack for an artifact, optionally targeting
 * an arbitrary user-chosen Minecraft client version (`targetMcVersion`).
 *
 * When `targetMcVersion` matches the artifact's cached pack format (or is omitted),
 * reuses the cached R2 `packs/` object via presigned redirect. Otherwise builds the
 * requested MC format on the fly from the durable `langs/` JSON bundle in milliseconds.
 */
export async function resolveArtifactPackDownload(
  artifactId: string,
  targetMcVersion?: string | null,
): Promise<ArtifactDownloadResult> {
  const cleanedTarget = targetMcVersion?.trim() || "";
  if (!cleanedTarget) {
    const cached = await ensureArtifactPackDownloadUrl(artifactId);
    return { kind: "redirect", ...cached };
  }

  const detail = await getArtifactDetail(artifactId);
  if (!detail) {
    throw new Error("未找到对应的翻译成品");
  }

  const versionMeta = detail.version.metaJson as { mcVersionRaw?: string | null } | null;
  const sourceLangFormat: LangFormat = detail.version.langFormat === "lang" ? "lang" : "json";
  const defaultRange = resolvePackFormatRange({
    mcVersion: detail.version.mcVersion,
    mcVersionRaw: versionMeta?.mcVersionRaw ?? null,
    langFormat: sourceLangFormat,
  });
  const requestedRange = resolvePackFormatRange({
    mcVersion: cleanedTarget,
  });

  const isEquivalentToDefault =
    defaultRange.packFormat === requestedRange.packFormat &&
    defaultRange.minFormat === requestedRange.minFormat &&
    defaultRange.maxFormat === requestedRange.maxFormat &&
    sourceLangFormat === requestedRange.recommendedLangFormat;

  if (isEquivalentToDefault) {
    const cached = await ensureArtifactPackDownloadUrl(artifactId);
    return { kind: "redirect", ...cached };
  }

  const db = getDb();
  const storage = getR2Storage();
  const rawJson = await storage.getObjectText(detail.artifact.langR2Key);
  const bundle = JSON.parse(rawJson) as StoredLangBundle;

  const { zipBytes } = buildResourcePackZip({
    modName: detail.version.displayName,
    modVersion: detail.version.modVersion,
    mcVersion: cleanedTarget,
    targetLang: detail.artifact.targetLang,
    namespaces: bundle.namespaces,
  });

  await db
    .update(translationArtifacts)
    .set({
      downloadCount: sql`${translationArtifacts.downloadCount} + 1`,
      lastDownloadedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(translationArtifacts.id, artifactId));

  const safeModId = detail.version.modId.replace(/[^a-z0-9_.-]/gi, "_");
  const safeVer = detail.version.modVersion.replace(/[^a-z0-9_.-]/gi, "_");
  const safeMc = cleanedTarget.replace(/[^a-z0-9_.-]/gi, "_");
  const fileName = `${safeModId}-${safeVer}-mc${safeMc}-${detail.artifact.targetLang}-pack.zip`;

  return {
    kind: "buffer",
    zipBytes,
    fileName,
    targetMcVersion: cleanedTarget,
  };
}
