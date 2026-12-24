import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { getDb, modVersions, translationTasks } from "@mod-l10n/db";
import { ERROR_CODES } from "@mod-l10n/shared";
import { getServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession();
  const userId = session?.user?.id;

  if (!userId) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.UNAUTHORIZED,
        message: "请先登录后查看你的翻译任务",
        items: [],
      },
      {
        status: 401,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      },
    );
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        task: translationTasks,
        version: modVersions,
      })
      .from(translationTasks)
      .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id))
      .where(eq(translationTasks.userId, userId))
      .orderBy(desc(translationTasks.createdAt))
      .limit(30);

    return NextResponse.json(
      {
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
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      },
    );
  } catch (err) {
    return NextResponse.json(
      { items: [], error: err instanceof Error ? err.message : "查询任务失败" },
      { status: 500 },
    );
  }
}
