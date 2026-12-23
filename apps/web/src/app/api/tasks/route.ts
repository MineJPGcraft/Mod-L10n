import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, modVersions, translationTasks } from "@mod-l10n/db";
import { getServerSession } from "@/lib/auth";

export async function GET() {
  const session = await getServerSession();
  const userId = session?.user?.id;

  try {
    const db = getDb();
    const baseQuery = db
      .select({
        task: translationTasks,
        version: modVersions,
      })
      .from(translationTasks)
      .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id));

    const rows = userId
      ? await baseQuery
          .where(eq(translationTasks.userId, userId))
          .orderBy(desc(translationTasks.createdAt))
          .limit(30)
      : await baseQuery.orderBy(desc(translationTasks.createdAt)).limit(20);

    return NextResponse.json({
      items: rows.map(({ task, version }) => ({
        id: task.id,
        status: task.status,
        mode: task.mode,
        fileName: task.fileName,
        progressDone: task.progressDone,
        progressTotal: task.progressTotal,
        tokenUsed: task.tokenUsed,
        errorCode: task.errorCode,
        errorDetail: task.errorDetail,
        artifactId: task.artifactId,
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
  } catch (err) {
    return NextResponse.json(
      { items: [], error: err instanceof Error ? err.message : "查询任务失败" },
      { status: 500 },
    );
  }
}
