"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  TERMINAL_TASK_STATUSES,
  type TaskSnapshot,
  type TaskStatus,
} from "@mod-l10n/shared";

const PIPELINE_STEPS: Array<{ key: string; label: string; statuses: TaskStatus[] }> = [
  { key: "upload", label: "文件上传", statuses: ["awaiting_upload"] },
  { key: "parse", label: "解包与查重", statuses: ["queued_parse", "parsing"] },
  { key: "translate", label: "AI 汉化与校验", statuses: ["queued_translate", "translating"] },
  { key: "package", label: "打包资源包", statuses: ["packaging"] },
  { key: "done", label: "成品就绪", statuses: ["completed", "reused_artifact"] },
];

function getStepIndex(status: TaskStatus): number {
  const idx = PIPELINE_STEPS.findIndex((s) => s.statuses.includes(status));
  return idx === -1 ? 0 : idx;
}

export function TaskMonitor({ initialTask }: { initialTask: TaskSnapshot }) {
  const [task, setTask] = useState<TaskSnapshot>(initialTask);
  const [streamState, setStreamState] = useState<"live" | "polling" | "closed">(
    TERMINAL_TASK_STATUSES.includes(initialTask.status) ? "closed" : "live",
  );
  const [confirming, setConfirming] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);

  const retryConfirm = async () => {
    setConfirming(true);
    setConfirmMessage(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}/confirm`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setConfirmMessage(body.message ?? "文件尚未上传完成，请返回上传页重新选择该模组文件");
      } else {
        setConfirmMessage("已确认上传并派发解析任务！");
      }
    } catch {
      setConfirmMessage("网络错误，请稍后重试");
    } finally {
      setConfirming(false);
    }
  };

  useEffect(() => {
    if (TERMINAL_TASK_STATUSES.includes(task.status)) {
      setStreamState("closed");
      return;
    }

    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    const es = new EventSource(`/api/tasks/${task.id}/stream`);

    const onUpdate = (event: MessageEvent) => {
      try {
        const next = JSON.parse(event.data) as TaskSnapshot;
        setTask(next);
        setStreamState(TERMINAL_TASK_STATUSES.includes(next.status) ? "closed" : "live");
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
      setStreamState("polling");
      if (!fallbackTimer) {
        fallbackTimer = setInterval(async () => {
          try {
            const res = await fetch(`/api/tasks/${task.id}`, { cache: "no-store" });
            if (res.ok) {
              const next = (await res.json()) as TaskSnapshot;
              setTask(next);
              if (TERMINAL_TASK_STATUSES.includes(next.status) && fallbackTimer) {
                clearInterval(fallbackTimer);
                setStreamState("closed");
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
  const pct =
    task.progressTotal > 0
      ? Math.min(100, Math.round((task.progressDone / task.progressTotal) * 100))
      : isSuccess
        ? 100
        : 0;

  return (
    <div className="space-y-6">
      <section
        className="rounded-2xl border p-6 sm:p-8"
        style={{
          borderColor: isSuccess
            ? "var(--brand)"
            : isFailed
              ? "var(--danger)"
              : "var(--border-subtle)",
          backgroundColor: "var(--surface-card)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: isFailed
                    ? "color-mix(in srgb, var(--danger) 14%, transparent)"
                    : "color-mix(in srgb, var(--brand) 14%, transparent)",
                  color: isFailed ? "var(--danger)" : "var(--brand)",
                }}
              >
                {!isTerminal && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {isSuccess && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                {isFailed && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{TASK_STATUS_LABELS[task.status]}</span>
              </span>

              <span
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                {task.mode === "agent_fallback" ? (
                  <>
                    <Wrench className="h-3 w-3" aria-hidden="true" />
                    <span>高级 Agent 探索模式</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>常规极速流水线</span>
                  </>
                )}
              </span>

              {!isTerminal && (
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {streamState === "live" ? "SSE 实时推送中" : "轮询同步中"}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight">
              {task.modInfo
                ? `${task.modInfo.displayName} v${task.modInfo.modVersion}`
                : task.fileName}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              {task.modInfo
                ? `ModID: ${task.modInfo.modId} · ${LOADER_LABELS[task.modInfo.loader]} · MC ${task.modInfo.mcVersion}`
                : `文件: ${task.fileName}`}
            </p>
          </div>

          {isSuccess && task.artifactId && (
            <div className="flex flex-wrap gap-2.5">
              <a
                href={`/api/artifacts/${task.artifactId}/download`}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold no-underline"
                style={{
                  backgroundColor: "var(--brand)",
                  color: "var(--brand-on)",
                }}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>下载汉化资源包 (.zip)</span>
              </a>
              <Link
                href={`/artifacts/${task.artifactId}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold no-underline"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-elevated)",
                  color: "var(--text-primary)",
                }}
              >
                <span>预览词条对照</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        {/* Stepper */}
        <nav aria-label="任务阶段进度" className="mt-7">
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {PIPELINE_STEPS.map((step, idx) => {
              const completed = isSuccess || idx < currentStepIdx;
              const active = !isFailed && !isSuccess && idx === currentStepIdx;
              return (
                <li
                  key={step.key}
                  aria-current={active ? "step" : undefined}
                  className="rounded-xl border px-3 py-2.5 text-sm"
                  style={{
                    borderColor:
                      active || completed ? "var(--brand)" : "var(--border-subtle)",
                    backgroundColor: active
                      ? "color-mix(in srgb, var(--brand) 12%, transparent)"
                      : "var(--surface-elevated)",
                    color:
                      active || completed ? "var(--text-primary)" : "var(--text-muted)",
                  }}
                >
                  <span className="block text-xs opacity-70">阶段 {idx + 1}</span>
                  <span className="font-semibold">{step.label}</span>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Entry Progress Bar */}
        <div className="mt-6 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span style={{ color: "var(--text-muted)" }}>
              词条翻译进度：{task.progressDone} / {task.progressTotal || "待解析"}
            </span>
            <span className="font-semibold">{pct}%</span>
          </div>
          <progress
            className="l10n-progress"
            value={task.progressTotal > 0 ? task.progressDone : isSuccess ? 100 : 0}
            max={task.progressTotal > 0 ? task.progressTotal : 100}
            aria-label="词条翻译进度"
          />
        </div>

        {/* Recovery prompt if task is stuck in awaiting_upload */}
        {task.status === "awaiting_upload" && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 text-sm"
            style={{
              borderColor: "var(--warning)",
              backgroundColor: "color-mix(in srgb, var(--warning) 8%, transparent)",
            }}
          >
            <div className="space-y-1">
              <p className="font-semibold">文件尚未确认入队</p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                如果上一次上传中断，点击“重新上传该模组”选择同一个 .jar 文件即可自动续传并开始翻译；如果文件已传完可点右侧检测入队。
              </p>
              {confirmMessage && (
                <p className="text-xs font-medium" style={{ color: "var(--warning)" }}>
                  {confirmMessage}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={confirming}
                onClick={retryConfirm}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
                style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
              >
                {confirming && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>检测文件并开始</span>
              </button>
              <Link
                href="/upload"
                className="inline-flex min-h-9 items-center rounded-lg px-3.5 text-xs font-semibold no-underline"
                style={{ backgroundColor: "var(--brand)", color: "var(--brand-on)" }}
              >
                重新上传该模组
              </Link>
            </div>
          </div>
        )}

        {/* Error Box */}
        {isFailed && (
          <div
            role="alert"
            className="mt-6 rounded-xl border p-4 text-sm"
            style={{
              borderColor: "var(--danger)",
              color: "var(--danger)",
              backgroundColor: "color-mix(in srgb, var(--danger) 8%, transparent)",
            }}
          >
            <p className="font-semibold">
              失败错误码：{task.errorCode ?? "UNKNOWN_ERROR"}
            </p>
            <p className="mt-1">{task.errorDetail ?? "任务执行异常，请重试"}</p>
          </div>
        )}
      </section>

      {/* Telemetry & Metadata */}
      <section
        className="grid gap-4 rounded-2xl border p-5 text-sm sm:grid-cols-4"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-card)",
        }}
      >
        <div>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Token 消耗
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-base font-semibold">
            <Cpu className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
            {task.tokenUsed.toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            使用模型
          </p>
          <p className="mt-1 text-base font-semibold">{task.modelName ?? "等待分配"}</p>
        </div>
        <div>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            重试次数
          </p>
          <p className="mt-1 text-base font-semibold">{task.attempt}</p>
        </div>
        <div>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            文件 SHA-256
          </p>
          <p className="mt-1 truncate font-mono text-xs" title={task.uploadSha256}>
            {task.uploadSha256}
          </p>
        </div>
      </section>
    </div>
  );
}
