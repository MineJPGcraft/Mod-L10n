"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Eye, Package, Search } from "lucide-react";
import {
  MC_RESOURCE_PACK_TARGETS,
  resolveDefaultTargetMcVersion,
  type ModVersionArtifact,
} from "@mod-l10n/shared";
import { formatDateTimeCN } from "@/lib/datetime";
import { PackSelectButton } from "./pack-select-button";

interface ModVersionsBrowserProps {
  modName: string;
  versions: ModVersionArtifact[];
  initialMcVersion?: string;
}

export function ModVersionsBrowser({
  modName,
  versions,
  initialMcVersion = "",
}: ModVersionsBrowserProps) {
  const selectId = useId();
  const latest = versions[0]!;
  const defaultTargetMc = resolveDefaultTargetMcVersion(
    initialMcVersion || latest.mcVersion,
    latest.langFormat,
  );

  const [targetMcVersion, setTargetMcVersion] = useState<string>(defaultTargetMc);
  const [keyword, setKeyword] = useState<string>("");

  const selectedTargetInfo = useMemo(
    () =>
      MC_RESOURCE_PACK_TARGETS.find((t) => t.value === targetMcVersion) ??
      MC_RESOURCE_PACK_TARGETS[0]!,
    [targetMcVersion],
  );

  const filteredVersions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return versions;
    return versions.filter((v) =>
      `${v.modVersion} ${v.modId}`.toLowerCase().includes(q),
    );
  }, [versions, keyword]);

  const buildDownloadHref = (artifactId: string) =>
    `/api/artifacts/${artifactId}/download?mcVersion=${encodeURIComponent(targetMcVersion)}`;

  return (
    <div className="space-y-6">
      {/* Step 1: Choose Target Game Resource Pack Version */}
      <section className="surface-card rounded-2xl p-5 sm:p-6" aria-labelledby="target-mc-heading">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <h2 id="target-mc-heading" className="text-base font-bold sm:text-lg">
              选择下载的游戏资源包版本
            </h2>
            <p className="text-xs leading-relaxed sm:text-sm" style={{ color: "var(--text-muted)" }}>
              模组语言文件仅与<strong>模组版本</strong>有关，与加载器（Fabric / NeoForge / Forge / Quilt）无关。请选择你游玩的 Minecraft 版本，系统会自动按对应资源包格式打包导出。
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end lg:shrink-0">
            <div className="w-full sm:w-64">
              <label
                htmlFor={selectId}
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                目标 Minecraft 版本
              </label>
              <select
                id={selectId}
                value={targetMcVersion}
                onChange={(e) => setTargetMcVersion(e.target.value)}
                className="field-input w-full rounded-xl px-3 py-2 text-sm"
              >
                {MC_RESOURCE_PACK_TARGETS.map((target) => (
                  <option key={target.value} value={target.value}>
                    {target.label}（{target.formatHint}）
                  </option>
                ))}
              </select>
            </div>

            <a
              href={buildDownloadHref(latest.artifactId)}
              className="btn-primary text-sm"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>下载最新版 v{latest.modVersion}</span>
            </a>
          </div>
        </div>

        <p
          className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t pt-3 text-xs"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
        >
          <Package className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            当前将导出适配 <strong style={{ color: "var(--text-primary)" }}>{selectedTargetInfo.label}</strong>（{selectedTargetInfo.formatHint}）的资源包，下载后放入{" "}
            <code className="font-mono">resourcepacks</code> 文件夹并在游戏内启用。
          </span>
        </p>
      </section>

      {/* Step 2: Mod Versions List */}
      <section className="space-y-4" aria-labelledby="mod-versions-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 id="mod-versions-heading" className="text-lg font-bold sm:text-xl">
              已收录的模组版本
            </h2>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums"
              style={{
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-secondary)",
              }}
            >
              {keyword.trim()
                ? `${filteredVersions.length} / ${versions.length}`
                : `${versions.length} 个版本`}
            </span>
          </div>

          {versions.length >= 6 && (
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索模组版本号…"
                aria-label="搜索模组版本号"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="field-input w-full rounded-xl py-2 ps-9 pe-3 text-sm"
              />
            </div>
          )}
        </div>

        {filteredVersions.length === 0 ? (
          <div className="surface-card rounded-2xl px-6 py-12 text-center">
            <p className="text-sm font-semibold">没有匹配的模组版本</p>
            <button
              type="button"
              onClick={() => setKeyword("")}
              className="btn-secondary mt-3 text-xs"
            >
              清除搜索
            </button>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="mod-versions-heading"
            className="table-wrapper"
          >
            <table className="versions-table">
              <caption className="visually-hidden">
                {modName} 已收录的模组版本列表
              </caption>
              <thead>
                <tr>
                  <th scope="col">模组版本</th>
                  <th scope="col">词条数量</th>
                  <th scope="col">累计下载</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredVersions.map((v) => {
                  const formattedTime = formatDateTimeCN(v.createdAt, { includeYear: true });
                  return (
                    <tr key={v.artifactId}>
                      <th scope="row">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="font-mono text-sm font-bold"
                            style={{ color: "var(--text-primary)" }}
                          >
                            v{v.modVersion}
                          </span>
                          {v.isBuiltinExtracted && (
                            <span
                              className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                              style={{
                                backgroundColor:
                                  "color-mix(in oklab, var(--success) 12%, transparent)",
                                color: "var(--success)",
                              }}
                            >
                              原版内置中文
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-normal"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <span className="font-mono">{v.modId}</span>
                          {formattedTime && (
                            <>
                              <span aria-hidden="true">·</span>
                              <time dateTime={v.createdAt}>{formattedTime}</time>
                            </>
                          )}
                        </div>
                      </th>
                      <td>
                        <span
                          className="text-sm font-semibold tabular-nums"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {v.entryCount.toLocaleString()} 条
                        </span>
                      </td>
                      <td>
                        <span
                          className="text-sm tabular-nums"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {v.downloadCount.toLocaleString()} 次
                        </span>
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <a
                            href={buildDownloadHref(v.artifactId)}
                            className="btn-primary min-h-9 px-3 py-1 text-xs"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>下载（{selectedTargetInfo.label}）</span>
                          </a>
                          <Link
                            href={`/artifacts/${v.artifactId}`}
                            className="btn-secondary min-h-9 px-2.5 py-1 text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>预览</span>
                          </Link>
                          <PackSelectButton
                            compact
                            item={{
                              artifactId: v.artifactId,
                              modId: v.modId,
                              displayName: v.displayName,
                              modVersion: v.modVersion,
                              mcVersion: v.mcVersion,
                              loader: v.loader,
                              targetLang: v.targetLang,
                              langFormat: v.langFormat,
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
