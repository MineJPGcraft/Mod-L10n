import { LOADER_LABELS, type ModLoader } from "./enums";

export interface PackMergeItem {
  artifactId: string;
  modId: string;
  displayName: string;
  modVersion: string;
  mcVersion: string;
  loader: ModLoader;
  targetLang?: string;
  langFormat?: "json" | "lang";
}

export interface ClientMergeWarning {
  code:
    | "mixed_loaders"
    | "format_mismatch"
    | "mixed_mc_versions"
    | "duplicate_mod_id"
    | "mixed_target_langs";
  severity: "warning" | "caution";
  title: string;
  detail: string;
}

export interface ClientMergeCompatibility {
  warnings: ClientMergeWarning[];
  distinctLoaders: ModLoader[];
  distinctMcVersions: string[];
  recommendedMcVersion: string;
  canMerge: boolean;
}

function parseSemver(mcVersion: string): { major: number; minor: number; patch: number } | null {
  const m = mcVersion.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: m[3] ? Number(m[3]) : 0 };
}

function compareMcDesc(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return 1;
  if (!pb) return -1;
  if (pb.major !== pa.major) return pb.major - pa.major;
  if (pb.minor !== pa.minor) return pb.minor - pa.minor;
  return pb.patch - pa.patch;
}

function classifyMcFormat(mcVersion: string): {
  isLegacyLang: boolean;
  isPre111Lang: boolean;
  usesMinMax: boolean;
} {
  const v = parseSemver(mcVersion);
  if (!v) return { isLegacyLang: false, isPre111Lang: false, usesMinMax: false };
  if (v.major >= 26) return { isLegacyLang: false, isPre111Lang: false, usesMinMax: true };
  if (v.major === 1 && v.minor <= 12) {
    return { isLegacyLang: true, isPre111Lang: v.minor <= 10, usesMinMax: false };
  }
  if (v.major === 1 && (v.minor > 21 || (v.minor === 21 && v.patch >= 9))) {
    return { isLegacyLang: false, isPre111Lang: false, usesMinMax: true };
  }
  return { isLegacyLang: false, isPre111Lang: false, usesMinMax: false };
}

/**
 * Browser-safe merge compatibility analyzer for UI warnings ("防唐提示").
 */
export function analyzeClientMergeCompatibility(
  items: PackMergeItem[],
): ClientMergeCompatibility {
  const warnings: ClientMergeWarning[] = [];
  const loaderSet = new Set<ModLoader>();
  const mcSet = new Set<string>();
  const langSet = new Set<string>();
  const modCounts = new Map<string, number>();
  const legacyFlags = new Set<boolean>();
  const legacyCasingBuckets = new Set<"pre111" | "111_112">();
  const minMaxFlags = new Set<boolean>();
  let legacyLangCount = 0;

  for (const item of items) {
    if (item.loader && item.loader !== "unknown") {
      loaderSet.add(item.loader);
    }
    const mc = item.mcVersion.trim();
    const hasKnownMc = Boolean(mc && mc.toLowerCase() !== "unknown");
    const fmt = classifyMcFormat(mc);
    const isLegacy = item.langFormat ? item.langFormat === "lang" : fmt.isLegacyLang;
    if (hasKnownMc || item.langFormat) {
      legacyFlags.add(isLegacy);
    }
    if (isLegacy) {
      legacyLangCount += 1;
      legacyCasingBuckets.add(hasKnownMc && fmt.isPre111Lang ? "pre111" : "111_112");
    }
    if (hasKnownMc) {
      mcSet.add(mc);
      minMaxFlags.add(fmt.usesMinMax);
    }
    langSet.add((item.targetLang ?? "zh_cn").toLowerCase());
    const key = item.modId.toLowerCase();
    modCounts.set(key, (modCounts.get(key) ?? 0) + 1);
  }

  const distinctLoaders = [...loaderSet];
  const distinctMcVersions = [...mcSet].sort(compareMcDesc);

  if (distinctLoaders.length > 1) {
    const names = distinctLoaders.map((l) => LOADER_LABELS[l] ?? l).join("、");
    warnings.push({
      code: "mixed_loaders",
      severity: "warning",
      title: "混选了不同加载器的模组",
      detail: `当前同时包含 ${names} 的翻译。同一个整合包通常只使用一种加载器，混拼可能导致部分译文无用或无法匹配。`,
    });
  }

  if (legacyFlags.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "旧版与新版语言格式不兼容",
      detail:
        "同时选择了 1.12.2 及以下（.lang 格式）与 1.13+（.json 格式）模组，合并包只能按所选目标版本生成一种格式。",
    });
  } else if (legacyCasingBuckets.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "旧版语言文件名大小写规则不同",
      detail:
        "MC 1.7–1.10 使用 zh_CN.lang，而 1.11–1.12.2 要求全小写 zh_cn.lang，请在下方选择你实际游玩的目标 MC 版本。",
    });
  } else if (minMaxFlags.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "资源包版本跨度较大",
      detail:
        "同时包含 MC 1.21.9+ / 26.x 与更早期版本，pack.mcmeta 格式不同，请在下方选好你实际游玩的目标版本。",
    });
  }

  if (distinctMcVersions.length > 1) {
    warnings.push({
      code: "mixed_mc_versions",
      severity: "caution",
      title: "选择了多个 Minecraft 版本",
      detail: `包含 MC ${distinctMcVersions.join("、")}。不同版本的词条键名可能有变化，建议确认后再使用。`,
    });
  }

  const dupes = [...modCounts.entries()].filter(([, n]) => n > 1);
  if (dupes.length > 0) {
    warnings.push({
      code: "duplicate_mod_id",
      severity: "caution",
      title: "同一个模组选了多个版本",
      detail: `${dupes.map(([id, n]) => `${id}（${n}个）`).join("、")} 存在重复，合并时排在后面的版本会覆盖相同词条。`,
    });
  }

  if (langSet.size > 1) {
    warnings.push({
      code: "mixed_target_langs",
      severity: "caution",
      title: "目标语言不一致",
      detail: `选中的成品包含不同语言（${[...langSet].join("、")}），合并后将统一写入主语言文件。`,
    });
  }

  const preferLegacyDefault = items.length > 0 && legacyLangCount === items.length;

  return {
    warnings,
    distinctLoaders,
    distinctMcVersions,
    recommendedMcVersion:
      distinctMcVersions[0] ?? (preferLegacyDefault ? "1.12.2" : "1.21.1"),
    canMerge: items.length >= 2,
  };
}
