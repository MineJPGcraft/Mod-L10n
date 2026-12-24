import type { ModLoader } from "./enums";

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
    }
    if (hasKnownMc) {
      mcSet.add(mc);
    }
    langSet.add((item.targetLang ?? "zh_cn").toLowerCase());
    const key = item.modId.toLowerCase();
    modCounts.set(key, (modCounts.get(key) ?? 0) + 1);
  }

  const distinctLoaders = [...loaderSet];
  const distinctMcVersions = [...mcSet].sort(compareMcDesc);

  if (legacyFlags.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "旧版与新版语言格式差异",
      detail:
        "同时选择了 1.12.2 及以下（.lang）与 1.13+（.json）模组，合并包将按下方目标游戏版本统一导出格式，请确认词条键名适用于你的游戏版本。",
    });
  }

  if (distinctMcVersions.length > 1 && legacyFlags.size <= 1) {
    warnings.push({
      code: "mixed_mc_versions",
      severity: "caution",
      title: "所选模组来自多个游戏版本",
      detail: `原始来源涉及 MC ${distinctMcVersions.join("、")}。资源包会按下方选择的目标游戏版本统一生成格式，如词条键名兼容即可正常使用。`,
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
