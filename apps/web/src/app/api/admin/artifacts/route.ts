import { NextResponse } from "next/server";
import { and, asc, desc, eq, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";
import {
  getDb,
  mods,
  modVersions,
  translationArtifacts,
  translationTasks,
  user,
} from "@mod-l10n/db";
import { requireAdmin } from "@/lib/admin";

export async function GET(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const visibility = searchParams.get("visibility") ?? "all"; // all | public | hidden
  const userId = (searchParams.get("userId") ?? "").trim();
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 20), 1), 100);
  const offset = Math.max(Number(searchParams.get("offset") ?? 0), 0);

  const db = getDb();
  const conditions = [];

  if (visibility === "public") {
    conditions.push(eq(translationArtifacts.isPublic, true));
  } else if (visibility === "hidden") {
    conditions.push(eq(translationArtifacts.isPublic, false));
  }

  // Strictly match artifacts FIRST CONTRIBUTED by this user (never mix in artifacts they merely reused)
  if (userId) {
    conditions.push(
      or(
        eq(translationArtifacts.createdByUserId, userId),
        and(
          sql`${translationArtifacts.createdByUserId} IS NULL`,
          sql`EXISTS (
            SELECT 1 FROM ${translationTasks} t
            WHERE t.artifact_id = ${translationArtifacts.id}
              AND t.status = 'completed'
              AND t.user_id = ${userId}
          )`,
        )!,
      )!,
    );
  }

  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(modVersions.displayName, pattern),
        ilike(modVersions.modId, pattern),
        ilike(modVersions.modVersion, pattern),
        ilike(modVersions.mcVersion, pattern),
        ilike(user.name, pattern),
        ilike(user.email, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(translationArtifacts)
    .innerJoin(modVersions, eq(translationArtifacts.modVersionId, modVersions.id))
    .leftJoin(user, eq(translationArtifacts.createdByUserId, user.id))
    .where(whereClause);

  const rows = await db
    .select({
      artifactId: translationArtifacts.id,
      createdByUserId: translationArtifacts.createdByUserId,
      creatorName: user.name,
      creatorEmail: user.email,
      creatorRole: user.role,
      creatorBanned: user.banned,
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
    .leftJoin(user, eq(translationArtifacts.createdByUserId, user.id))
    .where(whereClause)
    .orderBy(desc(translationArtifacts.createdAt))
    .limit(limit)
    .offset(offset);

  const artifactIds = rows.map((r) => r.artifactId);
  const fallbackCreatorMap = new Map<
    string,
    {
      id: string;
      name: string;
      email: string;
      role: "user" | "admin";
      banned: boolean;
      taskId: string;
    }
  >();
  const reuseCountMap = new Map<string, number>();

  if (artifactIds.length > 0) {
    const missingCreatorIds = rows
      .filter((r) => !r.createdByUserId)
      .map((r) => r.artifactId);

    const [fallbackRows, reuseRows] = await Promise.all([
      missingCreatorIds.length > 0
        ? db
            .select({
              artifactId: translationTasks.artifactId,
              taskId: translationTasks.id,
              status: translationTasks.status,
              createdAt: translationTasks.createdAt,
              userId: user.id,
              userName: user.name,
              userEmail: user.email,
              userRole: user.role,
              userBanned: user.banned,
            })
            .from(translationTasks)
            .innerJoin(user, eq(translationTasks.userId, user.id))
            .where(inArray(translationTasks.artifactId, missingCreatorIds))
            .orderBy(
              sql`CASE WHEN ${translationTasks.status} = 'completed' THEN 0 ELSE 1 END`,
              asc(translationTasks.createdAt),
            )
        : Promise.resolve([]),
      db
        .select({
          artifactId: translationTasks.artifactId,
          reuseCount: sql<number>`count(*)::int`,
        })
        .from(translationTasks)
        .where(
          and(
            inArray(translationTasks.artifactId, artifactIds),
            eq(translationTasks.status, "reused_artifact"),
            isNotNull(translationTasks.artifactId),
          ),
        )
        .groupBy(translationTasks.artifactId),
    ]);

    for (const tu of fallbackRows) {
      if (tu.artifactId && !fallbackCreatorMap.has(tu.artifactId)) {
        fallbackCreatorMap.set(tu.artifactId, {
          id: tu.userId,
          name: tu.userName,
          email: tu.userEmail,
          role: tu.userRole === "admin" ? "admin" : "user",
          banned: tu.userBanned,
          taskId: tu.taskId,
        });
      }
    }

    for (const rr of reuseRows) {
      if (rr.artifactId) {
        reuseCountMap.set(rr.artifactId, rr.reuseCount);
      }
    }
  }

  return NextResponse.json({
    total: countRow?.count ?? 0,
    items: rows.map((r) => {
      const directCreator =
        r.createdByUserId && r.creatorName && r.creatorEmail
          ? {
              id: r.createdByUserId,
              name: r.creatorName,
              email: r.creatorEmail,
              role: (r.creatorRole === "admin" ? "admin" : "user") as "user" | "admin",
              banned: Boolean(r.creatorBanned),
              taskId: "",
            }
          : null;

      return {
        artifactId: r.artifactId,
        modId: r.modId,
        displayName: r.displayName,
        loader: r.loader,
        modVersion: r.modVersion,
        mcVersion: r.mcVersion,
        targetLang: r.targetLang,
        entryCount: r.entryCount,
        qualityStatus: r.qualityStatus,
        isPublic: r.isPublic,
        packCached: r.packCached,
        downloadCount: r.downloadCount,
        reuseCount: reuseCountMap.get(r.artifactId) ?? 0,
        creator: directCreator ?? fallbackCreatorMap.get(r.artifactId) ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    }),
  });
}
