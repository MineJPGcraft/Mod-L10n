"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Layers,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { analyzeClientMergeCompatibility, LOADER_LABELS } from "@mod-l10n/shared";
import { usePackBuilder } from "./pack-builder-context";

const PRESET_MC_VERSIONS = [
  "26.4",
  "26.1",
  "1.21.11",
  "1.21.10",
  "1.21.4",
  "1.21.1",
  "1.20.4",
  "1.20.1",
  "1.19.2",
  "1.18.2",
  "1.16.5",
  "1.12.2",
  "1.7.10",
];

export function PackBuilderTray() {
  const { items, removeItem, clearItems } = usePackBuilder();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const packNameId = useId();
  const mcSelectId = useId();

  const [packName, setPackName] = useState("Mod-L10n-合并汉化包");
  const [targetMcVersion, setTargetMcVersion] = useState("");
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const compat = useMemo(() => analyzeClientMergeCompatibility(items), [items]);

  const mcOptions = useMemo(() => {
    const merged = new Set<string>([
      ...compat.distinctMcVersions,
      compat.recommendedMcVersion,
      ...PRESET_MC_VERSIONS,
    ]);
    return [...merged];
  }, [compat.distinctMcVersions, compat.recommendedMcVersion]);

  // Keep targetMcVersion synced to recommended version when options change
  useEffect(() => {
    if (!targetMcVersion || !mcOptions.includes(targetMcVersion)) {
      setTargetMcVersion(compat.recommendedMcVersion);
    }
  }, [compat.recommendedMcVersion, mcOptions, targetMcVersion]);

  if (items.length === 0) {
    return null;
  }

  const openModal = () => {
    setError(null);
    setSuccessMsg(null);
    dialogRef.current?.showModal();
  };

  const handleMergeDownload = async () => {
    if (items.length < 2) {
      setError("至少需要选择 2 个模组汉化包才能合并");
      return;
    }

    setMerging(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/artifacts/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artifactIds: items.map((i) => i.artifactId),
          packName: packName.trim() || "Mod-L10n-合并汉化包",
          targetMcVersion: targetMcVersion || compat.recommendedMcVersion,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? `合并下载失败（${res.status}）`);
      }

      const blob = await res.blob();
      const entryCount = res.headers.get("X-Merged-Entries");
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      const safeName = (packName.trim() || "Mod-L10n-合并汉化包").replace(
        /[\\/:*?"<>|]+/g,
        "_",
      );
      anchor.download = `${safeName}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);

      setSuccessMsg(
        entryCount
          ? `合并包已生成并开始下载（共 ${Number(entryCount).toLocaleString()} 条词条）。`
          : "合并包已生成并开始下载。",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "合并失败，请稍后重试");
    } finally {
      setMerging(false);
    }
  };

  const hasWarnings = compat.warnings.length > 0;

  return (
    <>
      {/* Compact Sticky Bottom Tray */}
      <aside
        aria-label="已选拼包清单"
        className="fixed inset-x-0 bottom-0 z-30 border-t px-4 py-3"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "color-mix(in oklab, var(--surface-card) 94%, transparent)",
          backdropFilter: "blur(14px)",
          paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))",
          paddingInlineStart: "max(1rem, env(safe-area-inset-left, 0px))",
          paddingInlineEnd: "max(1rem, env(safe-area-inset-right, 0px))",
        }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "color-mix(in oklab, var(--brand) 14%, transparent)",
                color: "var(--brand)",
              }}
              aria-hidden="true"
            >
              <Layers className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold">
                拼包清单：已选 {items.length} 个模组
                {items.length < 2 && (
                  <span className="ms-1.5 text-xs font-normal" style={{ color: "var(--text-muted)" }}>
                    （再选 1 个即可合并）
                  </span>
                )}
              </p>
              {hasWarnings && (
                <p
                  className="flex items-center gap-1 text-xs font-medium"
                  style={{ color: "var(--warning)" }}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>检测到 {compat.warnings.length} 项版本或加载器差异，请合并前核对</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearItems}
              className="btn-secondary min-h-10 px-3 text-xs sm:text-sm"
            >
              清空
            </button>
            <button
              type="button"
              onClick={openModal}
              className="btn-primary min-h-10 px-4 text-xs sm:text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>合并打包 ({items.length})</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Native Modal Dialog for Pack Merging & Compatibility Warnings */}
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="modal-dialog modal-dialog-wide"
      >
        <div className="space-y-5 p-5 sm:p-6">
          <div
            className="flex items-center justify-between gap-3 border-b pb-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div>
              <h1 id={titleId} className="text-lg font-bold sm:text-xl">
                合并模组汉化资源包
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                将多个模组的语言文件打包为单个 `.zip`，放入 `resourcepacks` 一次启用。
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="关闭合并窗口"
              className="inline-flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            >
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          </div>

          {/* Compatibility ("防唐") Warning Panel */}
          {hasWarnings && (
            <div
              role="alert"
              className="space-y-2.5 rounded-xl border p-4"
              style={{
                borderColor: "var(--warning)",
                backgroundColor: "color-mix(in oklab, var(--warning) 8%, var(--surface-card))",
              }}
            >
              <div
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: "var(--warning)" }}
              >
                <AlertTriangle className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span>合并前请注意以下差异</span>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm">
                {compat.warnings.map((w) => (
                  <li key={w.code} className="space-y-0.5">
                    <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
                      · {w.title}
                    </p>
                    <p style={{ color: "var(--text-secondary)" }}>{w.detail}</p>
                  </li>
                ))}
              </ul>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                如确认确实需要如此组合，你仍可在下方指定目标 MC 版本并继续合并。
              </p>
            </div>
          )}

          {/* Selected Mods List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              <span>已选模组（{items.length}）</span>
              <button
                type="button"
                onClick={() => {
                  clearItems();
                  dialogRef.current?.close();
                }}
                className="cursor-pointer underline"
              >
                全部清空
              </button>
            </div>
            <ul
              className="max-h-56 space-y-2 overflow-y-auto pe-1"
              role="list"
              style={{ overscrollBehavior: "contain" }}
            >
              {items.map((item) => (
                <li
                  key={item.artifactId}
                  className="surface-elevated flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {item.displayName}{" "}
                      <span className="font-normal" style={{ color: "var(--text-muted)" }}>
                        v{item.modVersion}
                      </span>
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {LOADER_LABELS[item.loader] ?? item.loader} · MC {item.mcVersion}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item.artifactId)}
                    aria-label={`移除 ${item.displayName}`}
                    className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Pack Name & Target MC Version */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={packNameId}
                className="block text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                合并资源包名称
              </label>
              <input
                id={packNameId}
                type="text"
                maxLength={60}
                value={packName}
                onChange={(e) => setPackName(e.target.value)}
                placeholder="Mod-L10n-合并汉化包"
                className="field-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor={mcSelectId}
                className="block text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                目标 Minecraft 版本（决定资源包格式）
              </label>
              <select
                id={mcSelectId}
                value={targetMcVersion}
                onChange={(e) => setTargetMcVersion(e.target.value)}
                className="field-input w-full rounded-xl px-3 py-2 text-sm"
              >
                {mcOptions.map((ver) => (
                  <option key={ver} value={ver}>
                    MC {ver}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border px-3.5 py-2.5 text-sm font-medium"
              style={{
                borderColor: "var(--danger)",
                color: "var(--danger)",
                backgroundColor: "color-mix(in oklab, var(--danger) 7%, transparent)",
              }}
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium"
              style={{
                borderColor: "var(--success)",
                color: "var(--success)",
                backgroundColor: "color-mix(in oklab, var(--success) 7%, transparent)",
              }}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              autoFocus
              disabled={merging}
              onClick={() => dialogRef.current?.close()}
              className="btn-secondary text-sm"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={merging || items.length < 2}
              onClick={handleMergeDownload}
              className="btn-primary text-sm"
              style={
                hasWarnings
                  ? {
                      backgroundColor: "var(--warning)",
                      color: "#1c1917",
                    }
                  : undefined
              }
            >
              {merging ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>正在合并打包…</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {hasWarnings ? "了解提示，仍要合并下载 (.zip)" : "合并并下载 (.zip)"}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
