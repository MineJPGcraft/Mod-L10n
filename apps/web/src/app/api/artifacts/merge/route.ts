import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  analyzeMergeCompatibility,
  buildMergedResourcePackZip,
  type MergedModSource,
} from "@mod-l10n/core";
import { getDb, modVersions, translationArtifacts, translationTasks } from "@mod-l10n/db";
import { mergeArtifactsRequestSchema } from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { getCurrentUserWithRole } from "@/lib/admin";
import type { StoredLangBundle } from "@/lib/data";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "请求体必须为合法 JSON" }, { status: 400 });
  }

  const parsed = mergeArtifactsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? "合并参数不合法" },
      { status: 400 },
    );
  }

  // Deduplicate IDs while preserving the user's chosen order
  const orderedIds = [...new Set(parsed.data.artifactIds)];
  if (orderedIds.length < 2) {
    return NextResponse.json(
      { message: "请至少选择 2 个不同的模组汉化包进行合并" },
      { status: 400 },
    );
  }

  const db = getDb();
  const currentUser = await getCurrentUserWithRole();
  const isAdmin = Boolean(currentUser && currentUser.role === "admin" && !currentUser.banned);

  const rows = await db
    .select({
      artifactId: translationArtifacts.id,
      isPublic: translationArtifacts.isPublic,
      langR2Key: translationArtifacts.langR2Key,
      targetLang: translationArtifacts.targetLang,
      modId: modVersions.modId,
      displayName: modVersions.displayName,
      modVersion: modVersions.modVersion,
      mcVersion: modVersions.mcVersion,
      loader: modVersions.loader,
      langFormat: modVersions.langFormat,
    })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .where(inArray(translationArtifacts.id, orderedIds));

  // Allow access to public artifacts, admin, or private artifacts owned by the user's tasks
  let ownedArtifactIds = new Set<string>();
  const hiddenIds = rows.filter((r) => !r.isPublic).map((r) => r.artifactId);
  if (hiddenIds.length > 0 && currentUser && !isAdmin) {
    const ownedRows = await db
      .select({ artifactId: translationTasks.artifactId })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.userId, currentUser.id),
          inArray(translationTasks.artifactId, hiddenIds),
        ),
      );
    ownedArtifactIds = new Set(
      ownedRows.map((r) => r.artifactId).filter((v): v is string => Boolean(v)),
    );
  }

  const rowMap = new Map(
    rows
      .filter((r) => r.isPublic || isAdmin || ownedArtifactIds.has(r.artifactId))
      .map((r) => [r.artifactId, r]),
  );

  const orderedRows = orderedIds
    .map((id) => rowMap.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  if (orderedRows.length < 2) {
    return NextResponse.json(
      { message: "可用的汉化成品不足 2 个，可能已被删除或下架" },
      { status: 404 },
    );
  }

  const compat = analyzeMergeCompatibility(
    orderedRows.map((r) => ({
      artifactId: r.artifactId,
      modId: r.modId,
      displayName: r.displayName,
      modVersion: r.modVersion,
      mcVersion: r.mcVersion,
      loader: r.loader,
      targetLang: r.targetLang,
      langFormat: r.langFormat === "lang" ? "lang" : "json",
    })),
  );

  const targetMcVersion =
    parsed.data.targetMcVersion?.trim() || compat.recommendedMcVersion;

  const storage = getR2Storage();
  const modSources: MergedModSource[] = [];

  // Fetch durable JSON bundles from R2 in bounded batches of 6
  const BATCH = 6;
  try {
    for (let i = 0; i < orderedRows.length; i += BATCH) {
      const slice = orderedRows.slice(i, i + BATCH);
      const bundles = await Promise.all(
        slice.map(async (row) => {
          const raw = await storage.getObjectText(row.langR2Key);
          const bundle = JSON.parse(raw) as StoredLangBundle;
          return {
            modId: row.modId,
            modName: row.displayName,
            modVersion: row.modVersion,
            mcVersion: row.mcVersion,
            loader: row.loader,
            langFormat: row.langFormat === "lang" ? "lang" : "json",
            namespaces: bundle.namespaces,
          } satisfies MergedModSource;
        }),
      );
      modSources.push(...bundles);
    }
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "读取语言文件失败，请稍后重试" },
      { status: 500 },
    );
  }

  const merged = buildMergedResourcePackZip({
    packName: parsed.data.packName,
    mcVersion: targetMcVersion,
    targetLang: orderedRows[0]?.targetLang ?? "zh_cn",
    mods: modSources,
  });

  // Best-effort download count increment for all included artifacts
  await db
    .update(translationArtifacts)
    .set({
      downloadCount: sql`${translationArtifacts.downloadCount} + 1`,
      lastDownloadedAt: new Date(),
    })
    .where(inArray(translationArtifacts.id, orderedRows.map((r) => r.artifactId)))
    .catch(() => {});

  const safeBaseName = (parsed.data.packName?.trim() || "Mod-L10n-merged-pack")
    .replace(/[\\/:*?"<>|\r\n]+/g, "_")
    .slice(0, 60);
  const asciiFallback =
    safeBaseName.replace(/[^a-z0-9_.-]/gi, "_").replace(/^_+|_+$/g, "") ||
    "mod-l10n-merged-pack";
  const encodedUtf8 = encodeURIComponent(`${safeBaseName}.zip`);

  return new Response(Buffer.from(merged.zipBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${asciiFallback}.zip"; filename*=UTF-8''${encodedUtf8}`,
      "Cache-Control": "no-store",
      "X-Merged-Entries": String(merged.mergedEntryCount),
      "X-Overwritten-Keys": String(merged.overwrittenKeyCount),
      "X-Namespace-Count": String(merged.namespaceCount),
    },
  });
}
