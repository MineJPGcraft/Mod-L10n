import { NextResponse } from "next/server";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb, mods, modVersions, translationArtifacts } from "@mod-l10n/db";
import { requireAdmin } from "@/lib/admin";

export async function GET(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const visibility = searchParams.get("visibility") ?? "all"; // all | public | hidden
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 50), 1), 100);
  const offset = Math.max(Number(searchParams.get("offset") ?? 0), 0);

  const db = getDb();
  const conditions = [];

  if (visibility === "public") {
    conditions.push(eq(translationArtifacts.isPublic, true));
  } else if (visibility === "hidden") {
    conditions.push(eq(translationArtifacts.isPublic, false));
  }

  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(modVersions.displayName, pattern),
        ilike(modVersions.modId, pattern),
        ilike(modVersions.mcVersion, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .where(whereClause);

  const rows = await db
    .select({
      artifactId: translationArtifacts.id,
      modId: modVersions.modId,
      displayName: modVersions.displayName,
      loader: modVersions.loader,
      modVersion: modVersions.modVersion,
      mcVersion: modVersions.mcVersion,
      targetLang: translationArtifacts.targetLang,
      entryCount: translationArtifacts.entryCount,
      qualityStatus: translationArtifacts.qualityStatus,
      isPublic: translationArtifacts.isPublic,
      packCached: sql<boolean>`${translationArtifacts.packR2Key} IS NOT NULL`,
      downloadCount: translationArtifacts.downloadCount,
      createdAt: translationArtifacts.createdAt,
    })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .innerJoin(mods, eq(modVersions.modRecordId, mods.id))
    .where(whereClause)
    .orderBy(desc(translationArtifacts.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({
    total: countRow?.count ?? 0,
    items: rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
