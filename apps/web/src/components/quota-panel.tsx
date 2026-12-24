import type { CSSProperties } from "react";
import { Activity, Clock, Gauge, Layers, Type } from "lucide-react";
import type { QuotaBucket, UserQuotaSummary } from "@mod-l10n/shared";

interface QuotaItemConfig {
  key: string;
  label: string;
  unit: string;
  bucket: QuotaBucket;
  icon: typeof Type;
  emptyHint: string;
}

function getToneColor(used: number, limit: number): string {
  if (used >= limit) return "var(--danger)";
  if (used / Math.max(limit, 1) >= 0.8) return "var(--warning)";
  return "var(--brand)";
}

export function QuotaPanel({ quota }: { quota: UserQuotaSummary }) {
  const dailyTasksBlockedByActive =
    quota.dailyTasks.used < quota.dailyTasks.limit &&
    quota.dailyTasks.used + quota.concurrentTasks.used >= quota.dailyTasks.limit;
  const submittableDailyTasks = Math.max(
    0,
    quota.dailyTasks.limit - quota.dailyTasks.used - quota.concurrentTasks.used,
  );

  const items: QuotaItemConfig[] = [
    {
      key: "dailyEntries",
      label: "每日词条限额",
      unit: "条",
      bucket: quota.dailyEntries,
      icon: Type,
      emptyHint: "今日词条额度已用尽",
    },
    {
      key: "dailyTasks",
      label: "每日任务限额",
      unit: "次",
      bucket: quota.dailyTasks,
      icon: Layers,
      emptyHint: "今日任务次数已达上限",
    },
    {
      key: "concurrentTasks",
      label: "并发任务限额",
      unit: "个",
      bucket: quota.concurrentTasks,
      icon: Activity,
      emptyHint: "请等待进行中任务完成",
    },
  ];

  return (
    <section
      aria-label="当前可用额度"
      className="surface-card rounded-2xl p-4 sm:p-5"
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
              color: "var(--brand)",
            }}
            aria-hidden="true"
          >
            <Gauge className="h-4 w-4" />
          </span>
          <h2 className="text-sm font-bold sm:text-base">我的翻译额度</h2>
        </div>

        <span
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium"
          style={{
            backgroundColor: "var(--surface-elevated)",
            color: "var(--text-muted)",
          }}
        >
          <Clock className="h-3 w-3" aria-hidden="true" />
          <span>每日 00:00（UTC+8）重置</span>
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {items.map((item) => {
          const Icon = item.icon;
          const { used, limit, remaining } = item.bucket;
          const isDailyTaskCard = item.key === "dailyTasks";
          const isExhausted = used >= limit || (isDailyTaskCard && dailyTasksBlockedByActive);
          const fillColor =
            isDailyTaskCard && dailyTasksBlockedByActive
              ? "var(--warning)"
              : getToneColor(used, limit);
          const pct = Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));

          let helperText: string;
          if (used >= limit) {
            helperText = item.emptyHint;
          } else if (isDailyTaskCard && dailyTasksBlockedByActive) {
            helperText = `含 ${quota.concurrentTasks.used} 个进行中已达上限，暂不可新提交`;
          } else if (isDailyTaskCard && quota.concurrentTasks.used > 0) {
            helperText = `还可新提交 ${submittableDailyTasks.toLocaleString()} 次（另有 ${quota.concurrentTasks.used} 个进行中）`;
          } else if (item.key === "concurrentTasks") {
            helperText = `还可同时进行 ${remaining.toLocaleString()} ${item.unit}`;
          } else {
            helperText = `今日剩余 ${remaining.toLocaleString()} ${item.unit}`;
          }

          return (
            <div
              key={item.key}
              className="surface-elevated flex flex-col gap-2 rounded-xl p-3.5"
              style={{
                borderColor:
                  used >= limit
                    ? "color-mix(in oklab, var(--danger) 45%, var(--border-subtle))"
                    : isDailyTaskCard && dailyTasksBlockedByActive
                      ? "color-mix(in oklab, var(--warning) 45%, var(--border-subtle))"
                      : undefined,
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span
                  className="inline-flex items-center gap-1.5 font-semibold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: fillColor }} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                <span
                  className="font-semibold tabular-nums"
                  style={{
                    color:
                      used >= limit
                        ? "var(--danger)"
                        : isDailyTaskCard && dailyTasksBlockedByActive
                          ? "var(--warning)"
                          : "var(--text-muted)",
                  }}
                >
                  {pct}%
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <p className="text-base font-extrabold tabular-nums sm:text-lg">
                  {used.toLocaleString()}
                  <span
                    className="ms-1 text-xs font-medium"
                    style={{ color: "var(--text-muted)" }}
                  >
                    / {limit.toLocaleString()} {item.unit}
                  </span>
                </p>
              </div>

              <progress
                className="l10n-progress"
                value={Math.min(used, limit)}
                max={limit}
                aria-label={`${item.label}：已使用 ${used.toLocaleString()} / ${limit.toLocaleString()} ${item.unit}`}
                style={{ "--progress-bar-fill": fillColor } as CSSProperties}
              />

              <p
                className="text-xs"
                style={{
                  color:
                    used >= limit
                      ? "var(--danger)"
                      : isExhausted
                        ? "var(--warning)"
                        : "var(--text-muted)",
                }}
              >
                {helperText}
              </p>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
        仅实际完成的 AI 翻译任务与实际已翻译词条计入限额；进行中任务与已完成任务合计达到每日上限时暂停新提交（任务失败或取消后自动释放名额）。
      </p>
    </section>
  );
}
