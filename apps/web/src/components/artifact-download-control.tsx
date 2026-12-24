"use client";

import { useId, useState } from "react";
import { Download, Package } from "lucide-react";
import {
  MC_RESOURCE_PACK_TARGETS,
  resolveDefaultTargetMcVersion,
  type PackMergeItem,
} from "@mod-l10n/shared";
import { PackSelectButton } from "./pack-select-button";

interface ArtifactDownloadControlProps {
  artifactId: string;
  defaultMcVersion: string;
  langFormat: "json" | "lang";
  mergeItem: PackMergeItem;
}

export function ArtifactDownloadControl({
  artifactId,
  defaultMcVersion,
  langFormat,
  mergeItem,
}: ArtifactDownloadControlProps) {
  const selectId = useId();
  const [targetMcVersion, setTargetMcVersion] = useState<string>(() =>
    resolveDefaultTargetMcVersion(defaultMcVersion, langFormat),
  );

  const downloadHref = `/api/artifacts/${artifactId}/download?mcVersion=${encodeURIComponent(
    targetMcVersion,
  )}`;

  return (
    <div className="flex shrink-0 flex-col items-stretch gap-2.5 sm:items-start lg:items-end">
      <div className="w-full sm:w-72">
        <label
          htmlFor={selectId}
          className="mb-1 block text-xs font-semibold"
          style={{ color: "var(--text-muted)" }}
        >
          下载资源包目标游戏版本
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

      <div className="flex flex-wrap gap-2">
        <PackSelectButton item={mergeItem} />
        <a href={downloadHref} className="btn-primary text-sm">
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>下载汉化资源包 (.zip)</span>
        </a>
      </div>

      <p
        className="flex items-center gap-1.5 text-xs"
        style={{ color: "var(--text-muted)" }}
      >
        <Package className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          与加载器无关，放入 <code className="font-mono">resourcepacks</code> 文件夹后在游戏内启用
        </span>
      </p>
    </div>
  );
}
