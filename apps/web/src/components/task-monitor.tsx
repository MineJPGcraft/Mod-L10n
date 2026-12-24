"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Download,
  Eye,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import {
  ACTIVE_TASK_STATUSES,
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  TERMINAL_TASK_STATUSES,
  type TaskSnapshot,
  type TaskStatus,
} from "@mod-l10n/shared";
import { formatDateTimeCN } from "@/lib/datetime";

const PIPELINE_STEPS: Array<{ key: string; label: string; statuses: TaskStatus[] }> = [
  { key: "upload", label: "上传", statuses: ["awaiting_upload"] },
  { key: "parse", label: "解析", statuses: ["queued_parse", "parsing"] },
  { key: "translate", label: "翻译", statuses: ["queued_translate", "translating"] },
  { key: "package", label: "打包", statuses: ["packaging"] },
  { key: "done", label: "完成", statuses: ["completed", "reused_artifact"] },
];

function getStepIndex(status: TaskStatus): number {
  const idx = PIPELINE_STEPS.findIndex((s) => s.statuses.includes(status));
  return idx === -1 ? 0 : idx;
}

export function TaskMonitor({
  initialTask,
  canManage = false,
  canWithdrawArtifact = false,
  withdrawRemainingMinutes = null,
  withdrawBlockedReason = null,
  withdrawAdminWarning = null,
}: {
  initialTask: TaskSnapshot;
  canManage?: boolean;
  canWithdrawArtifact?: boolean;
  withdrawRemainingMinutes?: number | null;
  withdrawBlockedReason?: string | null;
  withdrawAdminWarning?: string | null;
}) {
  const router = useRouter();
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const deleteTitleId = useId();

  const [task, setTask] = useState<TaskSnapshot>(initialTask);
  const [confirming, setConfirming] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteArtifact, setDeleteArtifact] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const retryConfirm = async () => {
    setConfirming(true);
    setConfirmMessage(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}/confirm`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setConfirmMessage(body.message ?? "未检测到已上传文件，请点击“重新上传”再次选择该模组。");
      } else {
        setConfirmMessage("已开始处理，页面将自动更新进度。");
      }
    } catch {
      setConfirmMessage("网络异常，请稍后重试。");
    } finally {
      setConfirming(false);
    }
  };

  const handleCancelTask = async () => {
    setCancelling(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}/cancel`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.message ?? "取消任务失败");
      }
      setTask((prev) => ({
        ...prev,
        status: "cancelled",
        errorDetail: "已由用户取消",
      }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "取消任务失败，请稍后重试");
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setActionError(null);
    try {
      const shouldDeleteArtifact = canAlsoDeleteArtifact && deleteArtifact;
      const qs = shouldDeleteArtifact ? "?deleteArtifact=true" : "";
      const res = await fetch(`/api/tasks/${task.id}${qs}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.message ?? "删除失败");
      }
      deleteDialogRef.current?.close();
      router.push("/tasks");
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "删除失败，请稍后重试");
      deleteDialogRef.current?.close();
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (TERMINAL_TASK_STATUSES.includes(task.status)) {
      return;
    }

    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    const es = new EventSource(`/api/tasks/${task.id}/stream`);

    const onUpdate = (event: MessageEvent) => {
      try {
        const next = JSON.parse(event.data) as TaskSnapshot;
        setTask(next);
      } catch {
        // Ignore malformed frame
      }
    };

    es.addEventListener("progress", onUpdate);
    es.addEventListener("done", (event: MessageEvent) => {
      onUpdate(event);
      es.close();
    });

    es.onerror = () => {
      es.close();
      if (!fallbackTimer) {
        fallbackTimer = setInterval(async () => {
          try {
            const res = await fetch(`/api/tasks/${task.id}`, { cache: "no-store" });
            if (res.ok) {
              const next = (await res.json()) as TaskSnapshot;
              setTask(next);
              if (TERMINAL_TASK_STATUSES.includes(next.status) && fallbackTimer) {
                clearInterval(fallbackTimer);
              }
            }
          } catch {
            // Retry next tick
          }
        }, 2500);
      }
    };

    return () => {
      es.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
    };
  }, [task.id, task.status]);

  const isActive = ACTIVE_TASK_STATUSES.includes(task.status);
  const isTerminal = TERMINAL_TASK_STATUSES.includes(task.status);
  const isSuccess = task.status === "completed" || task.status === "reused_artifact";
  const isBuiltinExtract = task.mode === "builtin_extract";
  const isAgentFallback = task.mode === "agent_fallback";
  const isExploringWithoutCount = isAgentFallback && isActive && task.progressTotal === 0;
  const isFailed = task.status === "failed";
  const isCancelled = task.status === "cancelled";
  const currentStepIdx = getStepIndex(task.status);
  const statusColor = isFailed
    ? "var(--danger)"
    : isCancelled
      ? "var(--text-muted)"
      : isSuccess
        ? "var(--success)"
        : "var(--brand)";

  const pct =
    task.progressTotal > 0
      ? Math.min(100, Math.round((task.progressDone / task.progressTotal) * 100))
      : isSuccess
        ? 100
        : 0;

  const completedDuringSession =
    initialTask.status !== "completed" && task.status === "completed";
  const canAlsoDeleteArtifact = Boolean(
    (canWithdrawArtifact || (canManage && completedDuringSession)) &&
      task.status === "completed" &&
      task.artifactId,
  );

  return (
    <>
      <section
        className="surface-card rounded-2xl p-5 sm:p-8"
        style={{
          borderColor: isSuccess
            ? "color-mix(in oklab, var(--success) 45%, var(--border-subtle))"
            : isFailed
              ? "color-mix(in oklab, var(--danger) 45%, var(--border-subtle))"
              : undefined,
        }}
      >
        {/* Header Row */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: `color-mix(in oklab, ${statusColor} 12%, transparent)`,
                  color: statusColor,
                }}
              >
                {!isTerminal && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {isSuccess && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                {isFailed && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                {isCancelled && <Ban className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{TASK_STATUS_LABELS[task.status]}</span>
              </span>
              {isBuiltinExtract && isSuccess && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                    color: "var(--brand)",
                  }}
                >
                  已提取内置中文
                </span>
              )}
              {isAgentFallback && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor: "color-mix(in oklab, var(--warning) 14%, transparent)",
                    color: "var(--warning)",
                  }}
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>高级探索模式</span>
                </span>
              )}
            </div>

            <h1 className="page-title break-words">
              {task.modInfo
                ? `${task.modInfo.displayName} v${task.modInfo.modVersion}`
                : task.fileName}
            </h1>

            <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
              {task.modInfo && `${LOADER_LABELS[task.modInfo.loader]} · MC ${task.modInfo.mcVersion} · `}
              创建于{" "}
              <time dateTime={task.createdAt}>
                {formatDateTimeCN(task.createdAt, { includeYear: true })}
              </time>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuccess && task.artifactId && (
              <>
                <a
                  href={`/api/artifacts/${task.artifactId}/download`}
                  className="btn-primary flex-1 text-sm sm:flex-none"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>下载资源包</span>
                </a>
                <Link
                  href={`/artifacts/${task.artifactId}`}
                  className="btn-secondary flex-1 text-sm sm:flex-none"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>预览词条</span>
                </Link>
              </>
            )}

            {canManage && isActive && (
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancelTask}
                className="btn-secondary text-sm"
                style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
              >
                {cancelling ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{cancelling ? "正在取消…" : "取消任务"}</span>
              </button>
            )}

            {canManage && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => deleteDialogRef.current?.showModal()}
                aria-label="删除此翻译任务"
                className="btn-secondary px-3 text-sm"
                style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>删除</span>
              </button>
            )}
          </div>
        </div>

        {actionError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border px-4 py-3 text-sm font-medium"
            style={{
              borderColor: "var(--danger)",
              color: "var(--danger)",
              backgroundColor: "color-mix(in oklab, var(--danger) 7%, transparent)",
            }}
          >
            {actionError}
          </div>
        )}

        {/* Agent Exploration Mode Notice (prevents users from thinking it's stuck) */}
        {isAgentFallback && isActive && (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3.5 text-sm"
            style={{
              borderColor: "color-mix(in oklab, var(--warning) 45%, var(--border-subtle))",
              backgroundColor: "color-mix(in oklab, var(--warning) 7%, var(--surface-card))",
            }}
          >
            <Compass
              className="mt-0.5 h-4.5 w-4.5 shrink-0"
              style={{ color: "var(--warning)" }}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
                已自动触发高级探索模式，处理耗时较长，请耐心等待
              </p>
              <p className="text-xs leading-relaxed sm:text-sm" style={{ color: "var(--text-secondary)" }}>
                该模组未采用标准语言文件结构（可能包含嵌套 JAR、非标准本地化目录或格式异常的语言文件），系统正在后台逐步分析模组内部结构并定位可汉化文本。
                {task.progressTotal === 0
                  ? "探索阶段暂无法统计词条总数，进度条持续滑动即表示仍在正常运行 ；如不想等待，可随时点击上方「取消任务」。"
                  : "已完成结构定位并进入翻译阶段，页面将持续实时更新进度。"}
              </p>
            </div>
          </div>
        )}

        {/* Built-in Chinese Extraction Notice */}
        {isBuiltinExtract && isSuccess && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3.5 text-sm"
            style={{
              borderColor: "color-mix(in oklab, var(--brand) 40%, var(--border-subtle))",
              backgroundColor: "color-mix(in oklab, var(--brand) 7%, var(--surface-card))",
            }}
          >
            <CheckCircle2
              className="mt-0.5 h-4.5 w-4.5 shrink-0"
              style={{ color: "var(--brand)" }}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
                检测到该模组已内置有效的简体中文翻译
              </p>
              <p className="text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
                系统已直接提取模组原版简体中文语言文件并打包为资源包，结束本次任务（未使用 AI 翻译，不消耗每日词条额度）。
              </p>
            </div>
          </div>
        )}

        {/* User Custom Notes Summary */}
        {task.userNotes && (
          <div className="surface-elevated mt-5 flex items-start gap-2.5 rounded-xl px-4 py-3 text-xs sm:text-sm">
            <MessageSquareText
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: "var(--brand)" }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="font-semibold" style={{ color: "var(--text-secondary)" }}>
                翻译补充说明
              </p>
              <p className="mt-0.5 whitespace-pre-line" style={{ color: "var(--text-muted)" }}>
                {task.userNotes}
              </p>
            </div>
          </div>
        )}

        {/* Responsive 5-Step Progress Indicator */}
        <nav aria-label="处理阶段" className="mt-7">
          <ol className="grid grid-cols-5 gap-2 sm:gap-3">
            {PIPELINE_STEPS.map((step, idx) => {
              const completed = isSuccess || (!isFailed && !isCancelled && idx < currentStepIdx);
              const active = !isFailed && !isCancelled && !isSuccess && idx === currentStepIdx;
              return (
                <li
                  key={step.key}
                  aria-current={active ? "step" : undefined}
                  className="flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-center transition-colors"
                  style={{
                    borderColor: active
                      ? "var(--brand)"
                      : completed
                        ? "color-mix(in oklab, var(--success) 45%, var(--border-subtle))"
                        : "var(--border-subtle)",
                    backgroundColor: active
                      ? "color-mix(in oklab, var(--brand) 9%, var(--surface-elevated))"
                      : completed
                        ? "color-mix(in oklab, var(--success) 6%, var(--surface-elevated))"
                        : "var(--surface-elevated)",
                  }}
                >
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold"
                    style={{
                      backgroundColor: completed
                        ? "var(--success)"
                        : active
                          ? "var(--brand)"
                          : "var(--surface-card)",
                      color: completed || active ? "var(--brand-on)" : "var(--text-muted)",
                      border: completed || active ? "none" : "1px solid var(--border-subtle)",
                    }}
                    aria-hidden="true"
                  >
                    {completed ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                  </span>
                  <span
                    className="text-xs font-semibold sm:text-sm"
                    style={{
                      color: active || completed ? "var(--text-primary)" : "var(--text-muted)",
                    }}
                  >
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Progress Bar */}
        <div className="mt-6 space-y-2" role="status" aria-live="polite">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span style={{ color: "var(--text-muted)" }}>
              {isCancelled
                ? "任务已取消，后台翻译已中止"
                : isBuiltinExtract && isSuccess
                  ? `已直接提取模组原版简体中文（共 ${task.progressTotal.toLocaleString()} 条词条）`
                  : isExploringWithoutCount
                    ? "正在高级探索模组结构并定位语言文件（后台运行中）…"
                    : task.progressTotal > 0
                      ? `${isAgentFallback && isActive ? "探索完成，正在翻译词条" : "翻译进度"}：${task.progressDone.toLocaleString()} / ${task.progressTotal.toLocaleString()} 条`
                      : isSuccess
                        ? "汉化资源包已准备就绪"
                        : isFailed
                          ? "任务已中断"
                          : "正在等待处理…"}
            </span>
            {!isCancelled && !isExploringWithoutCount && (task.progressTotal > 0 || isSuccess) && (
              <span className="font-semibold tabular-nums">{pct}%</span>
            )}
          </div>
          {isExploringWithoutCount ? (
            <progress
              className="l10n-progress"
              aria-label="高级探索模式正在分析模组结构"
              style={{ "--progress-bar-fill": "var(--warning)" } as CSSProperties}
            />
          ) : (
            <progress
              className="l10n-progress"
              value={task.progressTotal > 0 ? task.progressDone : isSuccess ? 100 : 0}
              max={task.progressTotal > 0 ? task.progressTotal : 100}
              aria-label="汉化进度"
            />
          )}
        </div>

        {/* Recovery Box for awaiting_upload */}
        {task.status === "awaiting_upload" && (
          <div
            role="status"
            className="mt-6 flex flex-col gap-3 rounded-xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
            style={{
              borderColor: "var(--warning)",
              backgroundColor: "color-mix(in oklab, var(--warning) 7%, var(--surface-card))",
            }}
          >
            <div className="space-y-1">
              <p className="font-semibold">文件尚未上传完成</p>
              <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                如果刚才上传中断，请点击“重新上传”再次选择该文件即可继续。
              </p>
              {confirmMessage && (
                <p className="text-xs font-medium" style={{ color: "var(--warning)" }}>
                  {confirmMessage}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                disabled={confirming}
                onClick={retryConfirm}
                className="btn-secondary min-h-10 px-3.5 text-xs"
              >
                {confirming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>检测状态</span>
              </button>
              <Link href="/upload" className="btn-primary min-h-10 px-3.5 text-xs">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>重新上传</span>
              </Link>
            </div>
          </div>
        )}

        {/* Cancelled Box */}
        {isCancelled && (
          <div
            role="status"
            className="surface-elevated mt-6 flex flex-col gap-3 rounded-xl p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <p className="font-semibold">已取消本次翻译</p>
              <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                你可以随时重新上传该模组并修改补充说明后再次翻译。
              </p>
            </div>
            <Link href="/upload" className="btn-primary shrink-0 text-xs">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>重新上传</span>
            </Link>
          </div>
        )}

        {/* Failure Box with collapsible technical detail */}
        {isFailed && (
          <div
            role="alert"
            className="mt-6 space-y-3 rounded-xl border p-4 text-sm"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "color-mix(in oklab, var(--danger) 7%, var(--surface-card))",
            }}
          >
            <div className="flex items-start gap-2.5" style={{ color: "var(--danger)" }}>
              <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">汉化处理未能完成</p>
                <p className="text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
                  {task.errorDetail ?? "处理过程中出现异常，请尝试重新上传该模组。"}
                </p>
              </div>
            </div>

            {task.errorCode && (
              <details className="disclosure-box text-xs" style={{ color: "var(--text-muted)" }}>
                <summary>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>查看诊断信息</span>
                </summary>
                <p className="mt-1.5 font-mono">{task.errorCode}</p>
              </details>
            )}

            <div>
              <Link href="/upload" className="btn-secondary min-h-9 px-3.5 text-xs">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>重新上传模组</span>
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Native Modal Confirmation Dialog for Deleting Own Task */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby={deleteTitleId}
        className="modal-dialog"
      >
        <div className="space-y-4 p-6">
          <h1 id={deleteTitleId} className="text-lg font-bold">
            删除这条翻译记录？
          </h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {isActive
              ? "该任务仍在进行中，删除后将立即中止翻译并移除记录。"
              : "删除后将无法恢复此任务记录。"}
          </p>

          {canAlsoDeleteArtifact ? (
            <label
              className="surface-elevated flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm"
              style={
                withdrawAdminWarning
                  ? {
                      borderColor: "var(--danger)",
                      backgroundColor: "color-mix(in oklab, var(--danger) 7%, var(--surface-card))",
                    }
                  : undefined
              }
            >
              <input
                type="checkbox"
                checked={deleteArtifact}
                onChange={(e) => setDeleteArtifact(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="space-y-1">
                <span className="block font-medium">同时撤回并删除本次生成的汉化成品</span>
                {withdrawAdminWarning ? (
                  <span
                    className="block text-xs font-semibold leading-relaxed"
                    style={{ color: "var(--danger)" }}
                  >
                    {withdrawAdminWarning}
                  </span>
                ) : (
                  <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                    {withdrawRemainingMinutes !== null
                      ? `撤回期剩余约 ${withdrawRemainingMinutes} 分钟（无人复用时可撤回）；勾选后将从资源广场移除。`
                      : "勾选后将从资源广场移除该汉化包。"}
                  </span>
                )}
              </span>
            </label>
          ) : withdrawBlockedReason ? (
            <p
              className="surface-elevated rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
              style={{ color: "var(--text-muted)" }}
            >
              {withdrawBlockedReason}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => deleteDialogRef.current?.close()}
              className="btn-secondary text-sm"
            >
              保留
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="btn-primary text-sm"
              style={{ backgroundColor: "var(--danger)", color: "#ffffff" }}
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{deleting ? "正在删除…" : "确认删除"}</span>
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
