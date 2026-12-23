import { strToU8, zipSync, type Zippable } from "fflate";
import { serializeLangFile, type LangFormat } from "./lang";

export interface PackMcmetaResult {
  packMcmetaJson: string;
  usesMinMaxFormat: boolean;
  packFormat: number;
  recommendedLangFormat: LangFormat;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
}

function parseMcSemver(mcVersion: string): ParsedSemver | null {
  const m = mcVersion.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: m[3] ? Number(m[3]) : 0,
  };
}

/**
 * Maps a Minecraft version string to the corresponding resource pack format number
 * and determines whether MC 1.21.9+ / 26.x `min_format` / `max_format` syntax applies.
 */
export function resolvePackFormat(mcVersion: string): {
  format: number;
  usesMinMaxFormat: boolean;
  recommendedLangFormat: LangFormat;
} {
  const v = parseMcSemver(mcVersion);
  if (!v) {
    // Default modern 1.21.1+ resource pack
    return { format: 34, usesMinMaxFormat: false, recommendedLangFormat: "json" };
  }

  // Year-based Minecraft versioning (26.x+) introduced after 1.21.11
  if (v.major >= 26) {
    return { format: 84, usesMinMaxFormat: true, recommendedLangFormat: "json" };
  }

  if (v.major === 1) {
    if (v.minor > 21 || (v.minor === 21 && v.patch >= 9)) {
      const format = v.patch >= 11 ? 75 : 69;
      return { format, usesMinMaxFormat: true, recommendedLangFormat: "json" };
    }
    if (v.minor === 21) {
      if (v.patch >= 7) return { format: 64, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch === 6) return { format: 63, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch === 5) return { format: 55, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch === 4) return { format: 46, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch >= 2) return { format: 42, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      return { format: 34, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    }
    if (v.minor === 20) {
      if (v.patch >= 5) return { format: 32, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch >= 3) return { format: 22, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch === 2) return { format: 18, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      return { format: 15, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    }
    if (v.minor === 19) {
      if (v.patch >= 4) return { format: 13, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      if (v.patch === 3) return { format: 12, usesMinMaxFormat: false, recommendedLangFormat: "json" };
      return { format: 9, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    }
    if (v.minor === 18) return { format: 8, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    if (v.minor === 17) return { format: 7, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    if (v.minor === 16) {
      return { format: v.patch >= 2 ? 6 : 5, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    }
    if (v.minor === 15) return { format: 5, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    if (v.minor >= 13) return { format: 4, usesMinMaxFormat: false, recommendedLangFormat: "json" };
    if (v.minor >= 11) return { format: 3, usesMinMaxFormat: false, recommendedLangFormat: "lang" };
    if (v.minor >= 9) return { format: 2, usesMinMaxFormat: false, recommendedLangFormat: "lang" };
    return { format: 1, usesMinMaxFormat: false, recommendedLangFormat: "lang" };
  }

  return { format: 34, usesMinMaxFormat: false, recommendedLangFormat: "json" };
}

export function generatePackMcmeta(params: {
  modName: string;
  modVersion: string;
  mcVersion: string;
  targetLang?: string;
}): PackMcmetaResult {
  const { format, usesMinMaxFormat, recommendedLangFormat } = resolvePackFormat(
    params.mcVersion,
  );
  const langLabel = (params.targetLang ?? "zh_cn").toLowerCase() === "zh_cn" ? "简体中文" : params.targetLang;
  const description = `${params.modName} v${params.modVersion} ${langLabel}汉化资源包 (由 MCJPG Mod-L10n 构建)`;

  const packObj: Record<string, unknown> = usesMinMaxFormat
    ? {
        min_format: [format, 0],
        max_format: [Math.max(format, 99), 0],
        description,
      }
    : {
        pack_format: format,
        description,
      };

  return {
    packMcmetaJson: `${JSON.stringify({ pack: packObj }, null, 2)}\n`,
    usesMinMaxFormat,
    packFormat: format,
    recommendedLangFormat,
  };
}

export interface BuildResourcePackInput {
  modName: string;
  modVersion: string;
  mcVersion: string;
  targetLang?: string;
  /** Map of namespace -> translated key/value entries */
  namespaces: Record<string, Record<string, string>>;
  /** Optional explicit format override (defaults to MC version rule) */
  langFormat?: LangFormat;
  /** Optional pack.png icon bytes */
  iconBytes?: Uint8Array | null;
}

/**
 * Packs translated language files + dynamic pack.mcmeta (+ optional pack.png)
 * into a ready-to-drop Minecraft resource pack .zip archive.
 */
export function buildResourcePackZip(input: BuildResourcePackInput): {
  zipBytes: Uint8Array;
  mcmeta: PackMcmetaResult;
  includedFiles: string[];
} {
  const targetLang = (input.targetLang ?? "zh_cn").toLowerCase();
  const mcmeta = generatePackMcmeta({
    modName: input.modName,
    modVersion: input.modVersion,
    mcVersion: input.mcVersion,
    targetLang,
  });

  const format = input.langFormat ?? mcmeta.recommendedLangFormat;
  const fileExt = format === "lang" ? "lang" : "json";
  const langFileName =
    format === "lang" && targetLang === "zh_cn" ? "zh_CN.lang" : `${targetLang}.${fileExt}`;

  const zipEntries: Zippable = {
    "pack.mcmeta": strToU8(mcmeta.packMcmetaJson),
  };

  if (input.iconBytes && input.iconBytes.byteLength > 0) {
    zipEntries["pack.png"] = input.iconBytes;
  }

  for (const [namespace, entries] of Object.entries(input.namespaces)) {
    const safeNs = namespace.replace(/[^a-z0-9_.-]/gi, "_");
    const serialized = serializeLangFile(entries, format);
    zipEntries[`assets/${safeNs}/lang/${langFileName}`] = strToU8(serialized);
  }

  const zipBytes = zipSync(zipEntries, { level: 6 });

  return {
    zipBytes,
    mcmeta,
    includedFiles: Object.keys(zipEntries),
  };
}

export interface MergeCandidateMeta {
  artifactId: string;
  modId: string;
  displayName: string;
  modVersion: string;
  mcVersion: string;
  loader: string;
  targetLang?: string;
}

export interface MergeWarning {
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

export interface MergeCompatibilityReport {
  warnings: MergeWarning[];
  distinctLoaders: string[];
  distinctMcVersions: string[];
  recommendedMcVersion: string;
  recommendedLangFormat: LangFormat;
  canMerge: boolean;
}

function compareMcVersionsDesc(a: string, b: string): number {
  const pa = parseMcSemver(a);
  const pb = parseMcSemver(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return 1;
  if (!pb) return -1;
  if (pb.major !== pa.major) return pb.major - pa.major;
  if (pb.minor !== pa.minor) return pb.minor - pa.minor;
  return pb.patch - pa.patch;
}

/**
 * Analyzes selected mod artifacts before merging to warn the user about
 * mismatched loaders, Minecraft versions, pack/lang format conflicts, or duplicate mods.
 * Still keeps `canMerge: true` so advanced users can intentionally override.
 */
export function analyzeMergeCompatibility(
  items: MergeCandidateMeta[],
): MergeCompatibilityReport {
  const warnings: MergeWarning[] = [];

  const loaderSet = new Set<string>();
  const mcVersionSet = new Set<string>();
  const langSet = new Set<string>();
  const modIdCounts = new Map<string, string[]>();
  const langFormats = new Set<LangFormat>();
  const usesMinMaxSet = new Set<boolean>();

  for (const item of items) {
    const loader = item.loader.toLowerCase();
    if (loader && loader !== "unknown") {
      loaderSet.add(loader);
    }
    const mc = item.mcVersion.trim();
    if (mc && mc.toLowerCase() !== "unknown") {
      mcVersionSet.add(mc);
      const resolved = resolvePackFormat(mc);
      langFormats.add(resolved.recommendedLangFormat);
      usesMinMaxSet.add(resolved.usesMinMaxFormat);
    }
    const lang = (item.targetLang ?? "zh_cn").toLowerCase();
    langSet.add(lang);

    const modKey = item.modId.toLowerCase();
    const list = modIdCounts.get(modKey) ?? [];
    list.push(`${item.displayName} v${item.modVersion}`);
    modIdCounts.set(modKey, list);
  }

  const distinctLoaders = [...loaderSet];
  const distinctMcVersions = [...mcVersionSet].sort(compareMcVersionsDesc);

  if (distinctLoaders.length > 1) {
    warnings.push({
      code: "mixed_loaders",
      severity: "warning",
      title: "选择了不同模组加载器",
      detail: `包含 ${distinctLoaders.join("、")} 的模组翻译。同一个整合包通常只使用一种加载器，混拼可能导致部分译文无法生效。`,
    });
  }

  if (langFormats.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "跨大版本语言格式不兼容",
      detail:
        "同时选择了旧版（1.12.2 及以下 .lang 格式）与新版（1.13+ .json 格式）模组，合并包只能按目标版本生成一种格式，旧/新版词条可能无法同时生效。",
    });
  } else if (usesMinMaxSet.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "资源包元数据版本跨度较大",
      detail:
        "同时包含 1.21.9+ / 26.x 与更早期 MC 版本，pack.mcmeta 格式不同，请确认下方选择的目标 MC 版本与你的游戏一致。",
    });
  }

  if (distinctMcVersions.length > 1) {
    warnings.push({
      code: "mixed_mc_versions",
      severity: "caution",
      title: "包含多个 Minecraft 版本",
      detail: `涉及 MC ${distinctMcVersions.join("、")}。不同版本的词条键名可能存在变动，建议核对后再启用。`,
    });
  }

  const duplicatedMods = [...modIdCounts.entries()].filter(([, list]) => list.length > 1);
  if (duplicatedMods.length > 0) {
    const names = duplicatedMods.map(([id, list]) => `${id}（${list.length} 个版本）`);
    warnings.push({
      code: "duplicate_mod_id",
      severity: "caution",
      title: "存在同一个模组的多个版本",
      detail: `${names.join("、")} 被重复选中，合并时排在后面的版本会覆盖前面相同的词条键。`,
    });
  }

  if (langSet.size > 1) {
    warnings.push({
      code: "mixed_target_langs",
      severity: "caution",
      title: "目标语言不一致",
      detail: `选中了多种语言（${[...langSet].join("、")}），将统一输出到合并包的目标语言文件。`,
    });
  }

  const recommendedMcVersion = distinctMcVersions[0] ?? "1.21.1";
  const recommendedLangFormat = resolvePackFormat(recommendedMcVersion).recommendedLangFormat;

  return {
    warnings,
    distinctLoaders,
    distinctMcVersions,
    recommendedMcVersion,
    recommendedLangFormat,
    canMerge: items.length >= 2,
  };
}

export interface MergedModSource {
  modId: string;
  modName: string;
  modVersion: string;
  mcVersion: string;
  loader: string;
  namespaces: Record<string, Record<string, string>>;
}

export interface BuildMergedResourcePackInput {
  packName?: string;
  mcVersion: string;
  targetLang?: string;
  langFormat?: LangFormat;
  mods: MergedModSource[];
}

/**
 * Merges multiple mods' translated language namespaces into one unified Minecraft resource pack .zip.
 */
export function buildMergedResourcePackZip(input: BuildMergedResourcePackInput): {
  zipBytes: Uint8Array;
  mcmeta: PackMcmetaResult;
  includedFiles: string[];
  mergedEntryCount: number;
  overwrittenKeyCount: number;
  namespaceCount: number;
} {
  const targetLang = (input.targetLang ?? "zh_cn").toLowerCase();
  const { format, usesMinMaxFormat, recommendedLangFormat } = resolvePackFormat(
    input.mcVersion,
  );
  const langFormat = input.langFormat ?? recommendedLangFormat;
  const fileExt = langFormat === "lang" ? "lang" : "json";
  const langFileName =
    langFormat === "lang" && targetLang === "zh_cn" ? "zh_CN.lang" : `${targetLang}.${fileExt}`;

  const mergedNamespaces: Record<string, Record<string, string>> = {};
  let overwrittenKeyCount = 0;

  for (const mod of input.mods) {
    for (const [rawNs, entries] of Object.entries(mod.namespaces)) {
      const safeNs = rawNs.replace(/[^a-z0-9_.-]/gi, "_");
      if (!mergedNamespaces[safeNs]) {
        mergedNamespaces[safeNs] = {};
      }
      const targetNs = mergedNamespaces[safeNs]!;
      for (const [k, v] of Object.entries(entries)) {
        if (Object.prototype.hasOwnProperty.call(targetNs, k)) {
          overwrittenKeyCount += 1;
        }
        targetNs[k] = v;
      }
    }
  }

  const label = input.packName?.trim() || "Mod-L10n 合并汉化包";
  const previewNames = input.mods
    .slice(0, 3)
    .map((m) => m.modName)
    .join("、");
  const suffix = input.mods.length > 3 ? ` 等 ${input.mods.length} 个模组` : "";
  const description = `${label}（含 ${previewNames}${suffix} · MC ${input.mcVersion} 由 MCJPG Mod-L10n 构建）`;

  const packObj: Record<string, unknown> = usesMinMaxFormat
    ? {
        min_format: [format, 0],
        max_format: [Math.max(format, 99), 0],
        description,
      }
    : {
        pack_format: format,
        description,
      };

  const packMcmetaJson = `${JSON.stringify({ pack: packObj }, null, 2)}\n`;
  const zipEntries: Zippable = {
    "pack.mcmeta": strToU8(packMcmetaJson),
  };

  let mergedEntryCount = 0;
  for (const [ns, entries] of Object.entries(mergedNamespaces)) {
    mergedEntryCount += Object.keys(entries).length;
    zipEntries[`assets/${ns}/lang/${langFileName}`] = strToU8(
      serializeLangFile(entries, langFormat),
    );
  }

  const zipBytes = zipSync(zipEntries, { level: 6 });

  return {
    zipBytes,
    mcmeta: {
      packMcmetaJson,
      usesMinMaxFormat,
      packFormat: format,
      recommendedLangFormat,
    },
    includedFiles: Object.keys(zipEntries),
    mergedEntryCount,
    overwrittenKeyCount,
    namespaceCount: Object.keys(mergedNamespaces).length,
  };
}
