import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ArrowRight, Upload } from "lucide-react";
import { getDb, modVersions, translationTasks } from "@mod-l10n/db";
import {
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  type ModLoader,
  type TaskStatus,
} from "@mod-l10n/shared";
import { getServerSession } from "@/lib/auth";

export const metadata: Metadata = {
  title: "我的翻译任务",
};

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const session = await getServerSession();
  const userId = session?.user?.id;

  let rows: Array<{
    task: typeof translationTasks.$inferSelect;
    version: typeof modVersions.$inferSelect | null;
  }> = [];
  let dbUnavailable = false;

  try {
    const db = getDb();
    const base = db
      .select({
        task: translationTasks,
        version: modVersions,
      })
      .from(translationTasks)
      .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id));

    rows = userId
      ? await base
          .where(eq(translationTasks.userId, userId))
          .orderBy(desc(translationTasks.createdAt))
          .limit(30)
      : await base.orderBy(desc(translationTasks.createdAt)).limit(20);
  } catch {
    dbUnavailable = true;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">翻译任务中心</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            {userId ? "查看你提交的模组汉化任务实时状态与历史成品" : "最近提交的翻译任务记录"}
          </p>
        </div>
        <Link
          href="/upload"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold no-underline"
          style={{
            backgroundColor: "var(--brand)",
            color: "var(--brand-on)",
          }}
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>新建翻译任务</span>
        </Link>
      </div>

      {dbUnavailable ? (
        <div
          role="status"
          className="rounded-2xl border p-5 text-sm"
          style={{ borderColor: "var(--warning)" }}
        >
          数据库连接未就绪，请先配置 PostgreSQL 并初始化迁移。
        </div>
      ) : rows.length === 0 ? (
        <div
          className="rounded-2xl border px-6 py-16 text-center"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-card)",
          }}
        >
          <p className="font-semibold">还没有翻译任务记录</p>
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            上传一个模组 .jar 文件体验自动抽取与 AI 汉化吧。
          </p>
        </div>
      ) : (
        <ul className="space-y-3" role="list">
          {rows.map(({ task, version }) => {
            const status = task.status as TaskStatus;
            const loader = (version?.loader ?? "unknown") as ModLoader;
            return (
              <li
                key={task.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 sm:p-5"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-card)",
                }}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{
                        backgroundColor:
                          status === "failed"
                            ? "color-mix(in srgb, var(--danger) 14%, transparent)"
                            : "color-mix(in srgb, var(--brand) 14%, transparent)",
                        color: status === "failed" ? "var(--danger)" : "var(--brand)",
                      }}
                    >
                      {TASK_STATUS_LABELS[status] ?? status}
                    </span>
                    <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {task.createdAt.toLocaleString("zh-CN")}
                    </span>
                  </div>
                  <p className="font-bold">
                    {version ? `${version.displayName} v${version.modVersion}` : task.fileName}
                  </p>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {version
                      ? `${LOADER_LABELS[loader]} · MC ${version.mcVersion} · 进度 ${task.progressDone}/${task.progressTotal}`
                      : `文件 ${task.fileName}`}
                  </p>
                </div>

                <Link
                  href={`/tasks/${task.id}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold no-underline"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-elevated)",
                    color: "var(--text-primary)",
                  }}
                >
                  <span>查看详情</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
