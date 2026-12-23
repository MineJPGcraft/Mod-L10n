"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  Loader2,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  TERMINAL_TASK_STATUSES,
  type TaskSnapshot,
  type TaskStatus,
} from "@mod-l10n/shared";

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

export function TaskMonitor({ initialTask }: { initialTask: TaskSnapshot }) {
  const [task, setTask] = useState<TaskSnapshot>(initialTask);
  const [confirming, setConfirming] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);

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

  const isTerminal = TERMINAL_TASK_STATUSES.includes(task.status);
  const isSuccess = task.status === "completed" || task.status === "reused_artifact";
  const isFailed = task.status === "failed";
  const currentStepIdx = getStepIndex(task.status);
  const statusColor = isFailed
    ? "var(--danger)"
    : isSuccess
      ? "var(--success)"
      : "var(--brand)";

  const pct =
    task.progressTotal > 0
      ? Math.min(100, Math.round((task.progressDone / task.progressTotal) * 100))
      : isSuccess
        ? 100
        : 0;

  return (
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
              <span>{TASK_STATUS_LABELS[task.status]}</span>
            </span>
          </div>

          <h1 className="page-title break-words">
            {task.modInfo
              ? `${task.modInfo.displayName} v${task.modInfo.modVersion}`
              : task.fileName}
          </h1>

          {task.modInfo && (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              {LOADER_LABELS[task.modInfo.loader]} · MC {task.modInfo.mcVersion}
            </p>
          )}
        </div>

        {isSuccess && task.artifactId && (
          <div className="flex flex-wrap gap-2.5">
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
          </div>
        )}
      </div>

      {/* Responsive 5-Step Progress Indicator */}
      <nav aria-label="处理阶段" className="mt-7">
        <ol className="grid grid-cols-5 gap-2 sm:gap-3">
          {PIPELINE_STEPS.map((step, idx) => {
            const completed = isSuccess || (!isFailed && idx < currentStepIdx);
            const active = !isFailed && !isSuccess && idx === currentStepIdx;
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
            {task.progressTotal > 0
              ? `翻译进度：${task.progressDone.toLocaleString()} / ${task.progressTotal.toLocaleString()} 条`
              : isSuccess
                ? "汉化资源包已准备就绪"
                : isFailed
                  ? "任务已中断"
                  : "正在等待处理…"}
          </span>
          {(task.progressTotal > 0 || isSuccess) && (
            <span className="font-semibold tabular-nums">{pct}%</span>
          )}
        </div>
        <progress
          className="l10n-progress"
          value={task.progressTotal > 0 ? task.progressDone : isSuccess ? 100 : 0}
          max={task.progressTotal > 0 ? task.progressTotal : 100}
          aria-label="汉化进度"
        />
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
  );
}
