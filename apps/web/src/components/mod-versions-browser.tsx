"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, Eye, Filter, RotateCcw, Search } from "lucide-react";
import {
  LOADER_LABELS,
  type ModLoader,
  type ModVersionArtifact,
} from "@mod-l10n/shared";
import { formatDateTimeCN } from "@/lib/datetime";
import { PackSelectButton } from "./pack-select-button";

interface ModVersionsBrowserProps {
  modName: string;
  versions: ModVersionArtifact[];
  availableLoaders: ModLoader[];
  availableMcVersions: string[];
  initialLoader?: string;
  initialMcVersion?: string;
}

export function ModVersionsBrowser({
  modName,
  versions,
  availableLoaders,
  availableMcVersions,
  initialLoader = "all",
  initialMcVersion = "",
}: ModVersionsBrowserProps) {
  const validInitialLoader =
    initialLoader !== "all" && availableLoaders.includes(initialLoader as ModLoader)
      ? (initialLoader as ModLoader)
      : "all";

  const trimmedInitialMc = initialMcVersion.trim();
  const exactInitialMc = availableMcVersions.find(
    (v) => v.toLowerCase() === trimmedInitialMc.toLowerCase(),
  );

  const [selectedLoader, setSelectedLoader] = useState<ModLoader | "all">(validInitialLoader);
  const [selectedMc, setSelectedMc] = useState<string>(exactInitialMc ?? "all");
  const [keyword, setKeyword] = useState<string>(exactInitialMc ? "" : trimmedInitialMc);

  const loaderCounts = useMemo(() => {
    const map = new Map<ModLoader, number>();
    for (const v of versions) {
      map.set(v.loader, (map.get(v.loader) ?? 0) + 1);
    }
    return map;
  }, [versions]);

  const mcCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of versions) {
      if (selectedLoader !== "all" && v.loader !== selectedLoader) continue;
      map.set(v.mcVersion, (map.get(v.mcVersion) ?? 0) + 1);
    }
    return map;
  }, [versions, selectedLoader]);

  const filteredVersions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return versions.filter((v) => {
      if (selectedLoader !== "all" && v.loader !== selectedLoader) return false;
      if (selectedMc !== "all" && v.mcVersion !== selectedMc) return false;
      if (q) {
        const haystack = `${v.modVersion} ${v.mcVersion} ${v.mcVersionRaw ?? ""} ${v.modId} ${LOADER_LABELS[v.loader]}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [versions, selectedLoader, selectedMc, keyword]);

  const hasActiveFilter =
    selectedLoader !== "all" || selectedMc !== "all" || keyword.trim().length > 0;

  const showFilterBar =
    availableLoaders.length > 1 ||
    availableMcVersions.length > 1 ||
    versions.length >= 6 ||
    hasActiveFilter;

  const resetFilters = () => {
    setSelectedLoader("all");
    setSelectedMc("all");
    setKeyword("");
  };

  const handleSelectLoader = (loader: ModLoader | "all") => {
    setSelectedLoader(loader);
    if (
      loader !== "all" &&
      selectedMc !== "all" &&
      !versions.some((v) => v.loader === loader && v.mcVersion === selectedMc)
    ) {
      setSelectedMc("all");
    }
  };

  return (
    <section className="space-y-4" aria-labelledby="mod-versions-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="mod-versions-heading" className="text-lg font-bold sm:text-xl">
            全部可用版本
          </h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums"
            style={{
              backgroundColor: "var(--surface-elevated)",
              color: "var(--text-secondary)",
            }}
          >
            {hasActiveFilter
              ? `${filteredVersions.length} / ${versions.length}`
              : `${versions.length} 个版本`}
          </span>
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={resetFilters}
            className="btn-secondary min-h-9 px-3 py-1 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>显示全部版本</span>
          </button>
        )}
      </div>

      {showFilterBar && (
        <div className="surface-card space-y-3.5 rounded-2xl p-4">
          {availableLoaders.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                <span>加载器</span>
              </span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="按加载器筛选">
                <button
                  type="button"
                  onClick={() => handleSelectLoader("all")}
                  aria-pressed={selectedLoader === "all"}
                  className="filter-pill"
                >
                  全部 ({versions.length})
                </button>
                {availableLoaders.map((loader) => (
                  <button
                    key={loader}
                    type="button"
                    onClick={() => handleSelectLoader(loader)}
                    aria-pressed={selectedLoader === loader}
                    className="filter-pill"
                  >
                    {LOADER_LABELS[loader]} ({loaderCounts.get(loader) ?? 0})
                  </button>
                ))}
              </div>
            </div>
          )}

          {availableMcVersions.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                游戏版本
              </span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="按游戏版本筛选">
                <button
                  type="button"
                  onClick={() => setSelectedMc("all")}
                  aria-pressed={selectedMc === "all"}
                  className="filter-pill"
                >
                  全部版本
                </button>
                {availableMcVersions.map((mc) => {
                  const count = mcCounts.get(mc) ?? 0;
                  const disabled = selectedLoader !== "all" && count === 0;
                  return (
                    <button
                      key={mc}
                      type="button"
                      disabled={disabled}
                      onClick={() => setSelectedMc(mc)}
                      aria-pressed={selectedMc === mc}
                      className="filter-pill"
                    >
                      MC {mc}
                      {count > 0 && selectedLoader === "all" && availableMcVersions.length > 1
                        ? ` (${count})`
                        : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(versions.length >= 6 || keyword.length > 0) && (
            <div className="relative max-w-sm">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="筛选模组版本号或 MC 版本…"
                aria-label="筛选模组版本号或游戏版本"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="field-input w-full rounded-xl py-2 ps-9 pe-3 text-sm"
              />
            </div>
          )}
        </div>
      )}

      {filteredVersions.length === 0 ? (
        <div className="surface-card rounded-2xl px-6 py-12 text-center">
          <p className="text-sm font-semibold">当前筛选条件下暂无匹配版本</p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            可以切换加载器或游戏版本，或查看 {modName} 的全部收录版本。
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="btn-secondary mt-4 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>重置筛选</span>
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
              {modName} 已收录的汉化资源包版本列表
            </caption>
            <thead>
              <tr>
                <th scope="col">模组版本</th>
                <th scope="col">游戏版本</th>
                <th scope="col">加载器</th>
                <th scope="col">词条与下载</th>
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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-md px-2 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--surface-elevated)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          MC {v.mcVersion}
                        </span>
                        {v.mcVersionRaw &&
                          v.mcVersionRaw !== v.mcVersion &&
                          v.mcVersionRaw.length <= 24 && (
                            <span
                              className="font-mono text-[11px]"
                              style={{ color: "var(--text-muted)" }}
                              title={`原始兼容范围：${v.mcVersionRaw}`}
                            >
                              {v.mcVersionRaw}
                            </span>
                          )}
                      </div>
                    </td>
                    <td>
                      <span
                        className="inline-block rounded-md px-2 py-0.5 text-xs font-semibold"
                        style={{
                          backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                          color: "var(--brand)",
                        }}
                      >
                        {LOADER_LABELS[v.loader]}
                      </span>
                    </td>
                    <td>
                      <div
                        className="text-xs tabular-nums"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        <span className="font-semibold">{v.entryCount.toLocaleString()}</span> 条词条
                      </div>
                      <div
                        className="mt-0.5 text-xs tabular-nums"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {v.downloadCount.toLocaleString()} 次下载
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={`/api/artifacts/${v.artifactId}/download`}
                          className="btn-primary min-h-9 px-3 py-1 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>下载</span>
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
  );
}
