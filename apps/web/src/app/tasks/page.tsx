import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  ListChecks,
  Lock,
  Upload,
} from "lucide-react";
import { getDb, modVersions, translationTasks } from "@mod-l10n/db";
import {
  ACTIVE_TASK_STATUSES,
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  type ModLoader,
  type TaskStatus,
} from "@mod-l10n/shared";
import { Pagination } from "@/components/pagination";
import { QuotaPanel } from "@/components/quota-panel";
import { SignInButton } from "@/components/sign-in-button";
import { TaskRowActions } from "@/components/task-row-actions";
import { getCurrentUserWithRole } from "@/lib/admin";
import { isCasdoorConfigured } from "@/lib/auth";
import {
  getArtifactWithdrawEligibilityMap,
  type ArtifactWithdrawEligibility,
} from "@/lib/data";
import { formatDateTimeCN } from "@/lib/datetime";
import { getUserQuotaUsage } from "@/lib/quota";

export const metadata: Metadata = {
  title: "我的任务",
};

export const dynamic = "force-dynamic";

type StatusFilter = "all" | "active" | "done" | "cancelled" | "failed";

const FILTER_OPTIONS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "active", label: "进行中" },
  { id: "done", label: "已完成" },
  { id: "cancelled", label: "已取消" },
  { id: "failed", label: "失败" },
];

const PAGE_SIZE = 12;

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rawFilter = typeof sp.status === "string" ? sp.status : "all";
  const statusFilter: StatusFilter =
    rawFilter === "active" ||
    rawFilter === "done" ||
    rawFilter === "cancelled" ||
    rawFilter === "failed"
      ? rawFilter
      : "all";
  const rawPage = Number(typeof sp.page === "string" ? sp.page : "1");
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const currentUser = await getCurrentUserWithRole();
  const userId = currentUser?.id;
  const casdoorEnabled = isCasdoorConfigured();

  // Strictly isolate guest visitors: never expose any logged-in user's tasks when unauthenticated
  if (!userId) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="page-title">我的任务</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            查看并管理你提交的模组汉化任务
          </p>
        </div>

        <section className="surface-card mx-auto flex max-w-lg flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
          <span
            className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
              color: "var(--brand)",
            }}
          >
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="text-lg font-bold">请先登录查看你的任务</h2>
          <p className="mt-1.5 max-w-sm text-sm" style={{ color: "var(--text-muted)" }}>
            登录后可查看个人提交的翻译进度、历史记录，并支持取消、删除或合并打包。
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            {casdoorEnabled && <SignInButton callbackURL="/tasks" />}
            <Link href="/" className="btn-secondary text-sm">
              浏览资源广场
            </Link>
          </div>
        </section>
      </div>
    );
  }

  let rows: Array<{
    task: typeof translationTasks.$inferSelect;
    version: typeof modVersions.$inferSelect | null;
  }> = [];
  let withdrawMap = new Map<string, ArtifactWithdrawEligibility>();
  let total = 0;
  let dbUnavailable = false;
  const quota = await getUserQuotaUsage(userId).catch(() => null);
  const isAdmin = currentUser?.role === "admin" && !currentUser.banned;

  try {
    const db = getDb();
    const conditions = [eq(translationTasks.userId, userId)];

    if (statusFilter === "active") {
      conditions.push(inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]));
    } else if (statusFilter === "done") {
      conditions.push(inArray(translationTasks.status, ["completed", "reused_artifact"]));
    } else if (statusFilter === "cancelled") {
      conditions.push(eq(translationTasks.status, "cancelled"));
    } else if (statusFilter === "failed") {
      conditions.push(eq(translationTasks.status, "failed"));
    }

    const whereClause = and(...conditions);

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(translationTasks)
      .where(whereClause);

    total = countRow?.count ?? 0;

    rows = await db
      .select({
        task: translationTasks,
        version: modVersions,
      })
      .from(translationTasks)
      .leftJoin(modVersions, eq(translationTasks.modVersionId, modVersions.id))
      .where(whereClause)
      .orderBy(desc(translationTasks.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);

    withdrawMap = await getArtifactWithdrawEligibilityMap({
      tasks: rows.map((r) => ({
        id: r.task.id,
        status: r.task.status,
        artifactId: r.task.artifactId,
      })),
      userId,
      isAdmin,
    }).catch(() => new Map());
  } catch {
    dbUnavailable = true;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <h1 className="page-title">我的任务</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            管理你提交的模组汉化任务，可随时取消、删除或勾选多个成品合并打包
          </p>
        </div>
        <Link href="/upload" className="btn-primary w-full text-sm sm:w-auto">
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>新建汉化任务</span>
        </Link>
      </div>

      {quota && <QuotaPanel quota={quota} />}

      {/* Filter Pills */}
      <nav aria-label="按任务状态筛选" className="tab-strip">
        {FILTER_OPTIONS.map((opt) => {
          const active = statusFilter === opt.id;
          const href = opt.id === "all" ? "/tasks" : `/tasks?status=${opt.id}`;
          return (
            <Link
              key={opt.id}
              href={href}
              aria-current={active ? "page" : undefined}
              className="tab-item no-underline"
              style={
                active
                  ? {
                      color: "var(--brand)",
                      fontWeight: 700,
                      borderBottom: "3px solid var(--brand)",
                    }
                  : undefined
              }
            >
              {opt.label}
            </Link>
          );
        })}
      </nav>

      {dbUnavailable ? (
        <div
          role="status"
          className="rounded-2xl border p-4 text-sm"
          style={{
            borderColor: "var(--warning)",
            backgroundColor: "color-mix(in oklab, var(--warning) 8%, var(--surface-card))",
          }}
        >
          暂时无法加载任务列表，请稍后刷新重试。
        </div>
      ) : rows.length === 0 ? (
        <section className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
          <ListChecks
            className="mb-3 h-10 w-10"
            style={{ color: "var(--text-muted)" }}
            aria-hidden="true"
          />
          <h2 className="text-base font-bold">暂无任务记录</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
            {statusFilter === "all"
              ? "上传一个模组 .jar 文件开始自动汉化。"
              : "当前筛选条件下没有任务。"}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {statusFilter !== "all" && (
              <Link href="/tasks" className="btn-secondary text-sm">
                查看全部任务
              </Link>
            )}
            <Link href="/upload" className="btn-primary text-sm">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>上传模组</span>
            </Link>
          </div>
        </section>
      ) : (
        <>
          <ul className="space-y-3" role="list">
            {rows.map(({ task, version }) => {
              const status = task.status as TaskStatus;
              const loader = (version?.loader ?? "unknown") as ModLoader;
              const isActive = ACTIVE_TASK_STATUSES.includes(status);
              const isSuccess = status === "completed" || status === "reused_artifact";
              const isFailed = status === "failed";
              const isCancelled = status === "cancelled";
              const statusColor = isFailed
                ? "var(--danger)"
                : isCancelled
                  ? "var(--text-muted)"
                  : isSuccess
                    ? "var(--success)"
                    : "var(--brand)";

              const title = version
                ? `${version.displayName} v${version.modVersion}`
                : task.fileName;

              const withdrawInfo =
                status === "completed" && task.artifactId
                  ? withdrawMap.get(task.artifactId) ?? null
                  : null;
              const canWithdrawArtifact = Boolean(withdrawInfo?.canWithdraw);
              const withdrawRemainingMinutes = withdrawInfo?.remainingMinutes ?? null;
              const withdrawBlockedReason =
                status === "completed" && task.artifactId && !canWithdrawArtifact
                  ? (withdrawInfo?.reason ??
                    "成品已归入社区公共库，删除记录不会影响广场汉化包。")
                  : null;

              const mergeItem =
                task.artifactId && version
                  ? {
                      artifactId: task.artifactId,
                      modId: version.modId,
                      displayName: version.displayName,
                      modVersion: version.modVersion,
                      mcVersion: version.mcVersion,
                      loader,
                      targetLang: task.targetLang,
                      langFormat: (version.langFormat === "lang" ? "lang" : "json") as
                        | "lang"
                        | "json",
                    }
                  : null;

              return (
                <li
                  key={task.id}
                  className="surface-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold"
                        style={{
                          backgroundColor: `color-mix(in oklab, ${statusColor} 12%, transparent)`,
                          color: statusColor,
                        }}
                      >
                        {isSuccess && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        {isFailed && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                        {isCancelled && <Ban className="h-3.5 w-3.5" aria-hidden="true" />}
                        {isActive && <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
                        <span>{TASK_STATUS_LABELS[status] ?? status}</span>
                      </span>
                      {task.mode === "builtin_extract" && isSuccess && (
                        <span
                          className="rounded-full px-2.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                            color: "var(--brand)",
                          }}
                        >
                          已提取内置中文
                        </span>
                      )}
                      {task.mode === "agent_fallback" && (
                        <span
                          className="rounded-full px-2.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor: "color-mix(in oklab, var(--warning) 14%, transparent)",
                            color: "var(--warning)",
                          }}
                        >
                          高级探索模式
                        </span>
                      )}
                      <time
                        dateTime={task.createdAt.toISOString()}
                        title={`${formatDateTimeCN(task.createdAt, { includeYear: true, includeSeconds: true })} (UTC+8)`}
                        style={{ color: "var(--text-muted)" }}
                      >
                        {formatDateTimeCN(task.createdAt)}
                      </time>
                    </div>

                    <p className="truncate text-base font-bold">{title}</p>

                    <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                      {version
                        ? `${LOADER_LABELS[loader]} · MC ${version.mcVersion}`
                        : task.fileName}
                      {task.mode === "agent_fallback" && isActive && task.progressTotal === 0
                        ? " · 正在深度探索模组结构（耗时较长，运行中）"
                        : task.progressTotal > 0
                          ? ` · 词条 ${task.progressDone}/${task.progressTotal}`
                          : ""}
                    </p>
                  </div>

                  <TaskRowActions
                    taskId={task.id}
                    title={title}
                    isActive={isActive}
                    canManage
                    canWithdrawArtifact={canWithdrawArtifact}
                    withdrawRemainingMinutes={withdrawRemainingMinutes}
                    withdrawBlockedReason={withdrawBlockedReason}
                    withdrawAdminWarning={withdrawInfo?.adminWarning ?? null}
                    mergeItem={mergeItem}
                  />
                </li>
              );
            })}
          </ul>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            basePath="/tasks"
            query={{ status: statusFilter }}
            ariaLabel="任务列表分页"
          />
        </>
      )}
    </div>
  );
}
