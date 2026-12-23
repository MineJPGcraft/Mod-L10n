import { NextResponse } from "next/server";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb, modVersions, translationTasks, user } from "@mod-l10n/db";
import { requireAdmin } from "@/lib/admin";

export async function GET(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { searchParams } = new URL(request.url);
  const status = (searchParams.get("status") ?? "all").trim();
  const q = (searchParams.get("q") ?? "").trim();
  const userId = (searchParams.get("userId") ?? "").trim();
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 20), 1), 100);
  const offset = Math.max(Number(searchParams.get("offset") ?? 0), 0);

  const db = getDb();
  const conditions = [];

  if (status && status !== "all") {
    conditions.push(eq(translationTasks.status, status));
  }
  if (userId) {
    conditions.push(eq(translationTasks.userId, userId));
  }
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(translationTasks.fileName, pattern),
        ilike(translationTasks.uploadSha256, pattern),
        ilike(modVersions.modId, pattern),
        ilike(modVersions.displayName, pattern),
        ilike(user.name, pattern),
        ilike(user.email, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(translationTasks)
    .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id))
    .leftJoin(user, eq(translationTasks.userId, user.id))
    .where(whereClause);

  const rows = await db
    .select({
      task: translationTasks,
      version: modVersions,
      submitterName: user.name,
      submitterEmail: user.email,
    })
    .from(translationTasks)
    .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id))
    .leftJoin(user, eq(translationTasks.userId, user.id))
    .where(whereClause)
    .orderBy(desc(translationTasks.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({
    total: countRow?.count ?? 0,
    items: rows.map(({ task, version, submitterName, submitterEmail }) => ({
      id: task.id,
      status: task.status,
      mode: task.mode,
      fileName: task.fileName,
      fileSize: task.fileSize,
      uploadSha256: task.uploadSha256,
      hasTmpFile: Boolean(task.tmpR2Key),
      progressDone: task.progressDone,
      progressTotal: task.progressTotal,
      tokenUsed: task.tokenUsed,
      modelName: task.modelName,
      errorCode: task.errorCode,
      errorDetail: task.errorDetail,
      attempt: task.attempt,
      artifactId: task.artifactId,
      submitterId: task.userId,
      submitterName: submitterName ?? null,
      submitterEmail: submitterEmail ?? null,
      submitter: submitterEmail ? `${submitterName ?? ""} (${submitterEmail})`.trim() : "匿名/系统",
      modInfo: version
        ? {
            modId: version.modId,
            displayName: version.displayName,
            loader: version.loader,
            modVersion: version.modVersion,
            mcVersion: version.mcVersion,
          }
        : null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    })),
  });
}
