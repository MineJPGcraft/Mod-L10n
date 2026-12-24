import { NextResponse } from "next/server";
import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb, translationArtifacts, translationTasks, user } from "@mod-l10n/db";
import { requireAdmin } from "@/lib/admin";

export async function GET(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 20), 1), 100);
  const offset = Math.max(Number(searchParams.get("offset") ?? 0), 0);

  const db = getDb();
  const whereClause = q
    ? or(ilike(user.name, `%${q}%`), ilike(user.email, `%${q}%`))
    : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(user)
    .where(whereClause);

  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      banReason: user.banReason,
      createdAt: user.createdAt,
      taskCount: sql<number>`count(${translationTasks.id})::int`,
      reusedTaskCount: sql<number>`count(${translationTasks.id}) FILTER (WHERE ${translationTasks.status} = 'reused_artifact')::int`,
      artifactCount: sql<number>`(
        SELECT count(*)::int
        FROM ${translationArtifacts} a
        WHERE a.created_by_user_id = ${user.id}
          OR (
            a.created_by_user_id IS NULL
            AND EXISTS (
              SELECT 1 FROM ${translationTasks} t
              WHERE t.artifact_id = a.id
                AND t.status = 'completed'
                AND t.user_id = ${user.id}
            )
          )
      )`,
    })
    .from(user)
    .leftJoin(translationTasks, eq(translationTasks.userId, user.id))
    .where(whereClause)
    .groupBy(user.id)
    .orderBy(desc(user.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({
    total: countRow?.count ?? 0,
    currentAdminId: authCheck.admin.id,
    items: rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
