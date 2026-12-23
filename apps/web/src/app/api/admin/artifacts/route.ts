import { NextResponse } from "next/server";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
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

  if (userId) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${translationTasks} t
        WHERE t.artifact_id = ${translationArtifacts.id}
          AND t.user_id = ${userId}
      )`,
    );
  }

  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(modVersions.displayName, pattern),
        ilike(modVersions.modId, pattern),
        ilike(modVersions.mcVersion, pattern),
        sql`EXISTS (
          SELECT 1 FROM ${translationTasks} t
          INNER JOIN "user" u ON u.id = t.user_id
          WHERE t.artifact_id = ${translationArtifacts.id}
            AND (u.name ILIKE ${pattern} OR u.email ILIKE ${pattern})
        )`,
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

  // Resolve creator user for each returned artifact (preferring the original 'completed' task)
  const artifactIds = rows.map((r) => r.artifactId);
  const creatorMap = new Map<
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

  if (artifactIds.length > 0) {
    const taskUsers = await db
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
      .where(inArray(translationTasks.artifactId, artifactIds))
      .orderBy(
        sql`CASE WHEN ${translationTasks.status} = 'completed' THEN 0 ELSE 1 END`,
        asc(translationTasks.createdAt),
      );

    for (const tu of taskUsers) {
      if (tu.artifactId && !creatorMap.has(tu.artifactId)) {
        creatorMap.set(tu.artifactId, {
          id: tu.userId,
          name: tu.userName,
          email: tu.userEmail,
          role: tu.userRole === "admin" ? "admin" : "user",
          banned: tu.userBanned,
          taskId: tu.taskId,
        });
      }
    }
  }

  return NextResponse.json({
    total: countRow?.count ?? 0,
    items: rows.map((r) => ({
      ...r,
      creator: creatorMap.get(r.artifactId) ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
