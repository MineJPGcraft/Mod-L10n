import { strToU8, zipSync, type Zippable } from "fflate";
import { serializeLangFile, type LangFormat } from "./lang";

export interface PackMcmetaResult {
  packMcmetaJson: string;
  usesMinMaxFormat: boolean;
  packFormat: number;
  minFormat: number;
  maxFormat: number;
  recommendedLangFormat: LangFormat;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
}

/** Generous forward-compatible ceiling for pure language resource packs in MC 1.21.9+ / 26.x+ */
const MODERN_MAX_PACK_FORMAT = 999;

/** Standard attribution notice embedded inside generated resource packs (CC BY-NC-SA 3.0 compliance) */
const PACK_CREDITS_TEXT = [
  "Mod-L10n · MCJPG Minecraft 模组汉化资源包",
  "服务提供：MCJPG 服务器交流组织 (https://mcjpg.org)",
  "",
  "标准译名署名与许可声明：",
  "本资源包在翻译过程中参考的 Minecraft 简体中文标准译名词库，节选并改编自：",
  "- 来源：中文 Minecraft Wiki《译名标准化》（Minecraft Wiki 社区贡献者）",
  "- 链接：https://zh.minecraft.wiki/w/Minecraft_Wiki:%E8%AF%91%E5%90%8D%E6%A0%87%E5%87%86%E5%8C%96?variant=zh-cn",
  "- 协议：知识共享 署名-非商业性使用-相同方式共享 3.0 (CC BY-NC-SA 3.0)",
  "- 协议链接：https://creativecommons.org/licenses/by-nc-sa/3.0/deed.zh-hans",
  "",
  "本资源包仅供非商业性社区交流与游戏体验使用，二次分发请保留本署名声明并以相同方式共享。",
  "本工具与 Mojang AB / Microsoft 无关。",
  "",
].join("\n");

function parseMcSemver(mcVersion: string): ParsedSemver | null {
  const m = mcVersion.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: m[3] ? Number(m[3]) : 0,
  };
}

function compareSemver(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

/**
 * Maps a Minecraft version string to the corresponding resource pack format number
 * and determines whether MC 1.21.9+ / 26.x `min_format` / `max_format` syntax applies.
 *
 * When `mcVersion` cannot be parsed (e.g. "unknown"), falls back to 1.12.2 (`pack_format: 3`)
 * if `fallbackLangFormat === "lang"`, or 1.21.1 (`pack_format: 34`) otherwise.
 */
export function resolvePackFormat(
  mcVersion: string,
  fallbackLangFormat?: LangFormat,
): {
  format: number;
  usesMinMaxFormat: boolean;
  recommendedLangFormat: LangFormat;
  isUnknownVersion: boolean;
} {
  const v = parseMcSemver(mcVersion);
  if (!v) {
    if (fallbackLangFormat === "lang") {
      // Legacy mod without declared mcversion (typically 1.12.2) -> pack_format 3 + lowercase zh_cn.lang
      return {
        format: 3,
        usesMinMaxFormat: false,
        recommendedLangFormat: "lang",
        isUnknownVersion: true,
      };
    }
    return {
      format: 34,
      usesMinMaxFormat: false,
      recommendedLangFormat: "json",
      isUnknownVersion: true,
    };
  }

  // Year-based Minecraft versioning (26.x+) introduced after 1.21.11
  if (v.major >= 26) {
    if (v.major === 26) {
      if (v.minor >= 4) return { format: 104, usesMinMaxFormat: true, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.minor === 3) return { format: 97, usesMinMaxFormat: true, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.minor === 2) return { format: 88, usesMinMaxFormat: true, recommendedLangFormat: "json", isUnknownVersion: false };
      return { format: 84, usesMinMaxFormat: true, recommendedLangFormat: "json", isUnknownVersion: false };
    }
    return { format: 104, usesMinMaxFormat: true, recommendedLangFormat: "json", isUnknownVersion: false };
  }

  if (v.major === 1) {
    if (v.minor > 21 || (v.minor === 21 && v.patch >= 9)) {
      const format = v.minor > 21 || v.patch >= 11 ? 75 : 69;
      return { format, usesMinMaxFormat: true, recommendedLangFormat: "json", isUnknownVersion: false };
    }
    if (v.minor === 21) {
      if (v.patch >= 7) return { format: 64, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch === 6) return { format: 63, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch === 5) return { format: 55, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch === 4) return { format: 46, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch >= 2) return { format: 42, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      return { format: 34, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    }
    if (v.minor === 20) {
      if (v.patch >= 5) return { format: 32, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch >= 3) return { format: 22, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch === 2) return { format: 18, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      return { format: 15, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    }
    if (v.minor === 19) {
      if (v.patch >= 4) return { format: 13, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      if (v.patch === 3) return { format: 12, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
      return { format: 9, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    }
    if (v.minor === 18) return { format: 8, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    if (v.minor === 17) return { format: 7, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    if (v.minor === 16) {
      return { format: v.patch >= 2 ? 6 : 5, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    }
    if (v.minor === 15) return { format: 5, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    if (v.minor >= 13) return { format: 4, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
    if (v.minor >= 11) return { format: 3, usesMinMaxFormat: false, recommendedLangFormat: "lang", isUnknownVersion: false };
    if (v.minor >= 9) return { format: 2, usesMinMaxFormat: false, recommendedLangFormat: "lang", isUnknownVersion: false };
    return { format: 1, usesMinMaxFormat: false, recommendedLangFormat: "lang", isUnknownVersion: false };
  }

  return { format: 34, usesMinMaxFormat: false, recommendedLangFormat: "json", isUnknownVersion: false };
}

/**
 * Resolves the highest pack_format strictly below an exclusive upper bound MC version
 * (e.g. `<1.22` or `[1.21.1,1.22)` -> covers all 1.21.x up to 75; `<1.21` -> 1.20.6 = 32).
 */
function resolveExclusiveUpperFormat(upperVer: string): number {
  const v = parseMcSemver(upperVer);
  if (!v) return MODERN_MAX_PACK_FORMAT;
  if (v.major >= 26) {
    if (v.major === 26 && v.minor <= 1) return 75; // <26.1 -> 1.21.11
    return Math.max(resolvePackFormat(upperVer).format - 1, 75);
  }
  if (v.major === 1) {
    if (v.minor >= 22) return 75; // <1.22 -> all 1.21.x (up to 1.21.11 = 75)
    if (v.minor === 21 && v.patch === 0) return 32; // <1.21 -> 1.20.5/1.20.6
    if (v.minor === 20 && v.patch === 0) return 13; // <1.20 -> 1.19.4
    if (v.minor === 19 && v.patch === 0) return 8; // <1.19 -> 1.18.2
    if (v.minor === 18 && v.patch === 0) return 7; // <1.18 -> 1.17.1
    if (v.minor === 17 && v.patch === 0) return 6; // <1.17 -> 1.16.5
    if (v.minor === 13 && v.patch === 0) return 3; // <1.13 -> 1.12.2
    const exact = resolvePackFormat(upperVer).format;
    return Math.max(1, exact - 1);
  }
  return MODERN_MAX_PACK_FORMAT;
}

/**
 * Resolves the highest pack_format within the same minor line (e.g. `1.21.x` or `~1.21.1`).
 */
function resolveWildcardUpperFormat(baseVer: string): number {
  const v = parseMcSemver(baseVer);
  if (!v) return MODERN_MAX_PACK_FORMAT;
  if (v.major >= 26) return MODERN_MAX_PACK_FORMAT;
  if (v.major === 1) {
    if (v.minor >= 21) return 75;
    if (v.minor === 20) return 32;
    if (v.minor === 19) return 13;
    if (v.minor === 18) return 8;
    if (v.minor === 17) return 7;
    if (v.minor === 16) return 6;
    if (v.minor === 12) return 3;
  }
  return resolvePackFormat(baseVer).format;
}

/**
 * Computes `[minFormat, maxFormat]` from a mod's primary `mcVersion` and optional raw
 * Maven/SemVer range string (e.g. `[1.20.1,1.21.4]`, `[1.21.1,1.22)`, `>=1.20.4 <=1.21.4`, `~1.21.1`).
 */
export function resolvePackFormatRange(params: {
  mcVersion: string;
  mcVersionRaw?: string | null;
  langFormat?: LangFormat;
}): {
  packFormat: number;
  minFormat: number;
  maxFormat: number;
  usesMinMaxFormat: boolean;
  recommendedLangFormat: LangFormat;
} {
  const base = resolvePackFormat(params.mcVersion, params.langFormat);

  // Unknown MC version with modern .json -> span 1.20.2 through modern versions cleanly
  if (base.isUnknownVersion) {
    if (base.recommendedLangFormat === "lang") {
      return {
        packFormat: 3,
        minFormat: 3,
        maxFormat: 3,
        usesMinMaxFormat: false,
        recommendedLangFormat: "lang",
      };
    }
    return {
      packFormat: 34,
      minFormat: 18,
      maxFormat: MODERN_MAX_PACK_FORMAT,
      usesMinMaxFormat: true,
      recommendedLangFormat: "json",
    };
  }

  let minFormat = base.format;
  let maxFormat = base.usesMinMaxFormat ? MODERN_MAX_PACK_FORMAT : base.format;
  const raw = params.mcVersionRaw?.trim();

  if (raw) {
    // 1. Maven range syntax: [low,high], [low,high), [low,)
    const mavenMatch = raw.match(
      /^([[(])\s*(\d+\.\d+(?:\.\d+)?)?\s*,\s*(\d+\.\d+(?:\.\d+)?)?\s*([\])])$/,
    );
    if (mavenMatch) {
      const lowVer = mavenMatch[2];
      const highVer = mavenMatch[3];
      const closeBracket = mavenMatch[4];
      if (lowVer) {
        minFormat = resolvePackFormat(lowVer, params.langFormat).format;
      }
      if (highVer) {
        maxFormat =
          closeBracket === "]"
            ? resolvePackFormat(highVer, params.langFormat).format
            : resolveExclusiveUpperFormat(highVer);
      } else {
        // Open upper bound like [1.21.1,)
        maxFormat = minFormat >= 18 ? MODERN_MAX_PACK_FORMAT : Math.max(minFormat, 17);
      }
    } else {
      // 2. SemVer / Fabric / Quilt syntax: ">=1.20.1 <1.21.5", ">=1.21.1", "~1.21.1", "1.21.x", "1.20.4 1.21.1"
      const ltExclusive = raw.match(/(?:^|[\s,])<\s*(\d+\.\d+(?:\.\d+)?)/);
      const lteInclusive = raw.match(/(?:^|[\s,])<=\s*(\d+\.\d+(?:\.\d+)?)/);
      const gteLower = raw.match(/(?:^|[\s,])>=\s*(\d+\.\d+(?:\.\d+)?)/);
      const hasWildcard = /[~^]|\.\s*[xX*]/.test(raw);

      if (gteLower?.[1]) {
        minFormat = resolvePackFormat(gteLower[1], params.langFormat).format;
      }

      if (lteInclusive?.[1]) {
        maxFormat = resolvePackFormat(lteInclusive[1], params.langFormat).format;
      } else if (ltExclusive?.[1]) {
        maxFormat = resolveExclusiveUpperFormat(ltExclusive[1]);
      } else if (gteLower?.[1]) {
        maxFormat = minFormat >= 18 ? MODERN_MAX_PACK_FORMAT : Math.max(minFormat, 17);
      } else if (hasWildcard) {
        maxFormat = resolveWildcardUpperFormat(params.mcVersion);
      } else {
        // Space/comma-separated list of explicit versions like "1.20.4 1.21.1"
        const allVers = [...raw.matchAll(/\b(\d+\.\d+(?:\.\d+)?)\b/g)]
          .map((m) => m[1]!)
          .map((s) => ({ str: s, parsed: parseMcSemver(s)! }))
          .filter((item) => Boolean(item.parsed))
          .sort((a, b) => compareSemver(a.parsed, b.parsed));
        if (allVers.length >= 2) {
          minFormat = resolvePackFormat(allVers[0]!.str, params.langFormat).format;
          maxFormat = resolvePackFormat(allVers[allVers.length - 1]!.str, params.langFormat).format;
        }
      }
    }
  }

  if (maxFormat < minFormat) {
    maxFormat = minFormat;
  }

  // Modern 1.21.9+ / 26.x+ packs always allow forward-compatible minor/major language pack loading
  if (minFormat >= 65 && maxFormat < MODERN_MAX_PACK_FORMAT) {
    maxFormat = Math.max(maxFormat, MODERN_MAX_PACK_FORMAT);
  }

  const usesMinMaxFormat = maxFormat >= 65;
  const packFormat = Math.min(Math.max(base.format, minFormat), maxFormat);

  return {
    packFormat,
    minFormat,
    maxFormat,
    usesMinMaxFormat,
    recommendedLangFormat: base.recommendedLangFormat,
  };
}

/**
 * Resolves the exact Minecraft language filename for the given target language,
 * format (`.json` vs `.lang`), and `pack_format`:
 * - MC 1.7–1.10 (`packFormat <= 2`, `.lang`): mixed-case country code (`zh_CN.lang`)
 * - MC 1.11–1.12.2 (`packFormat === 3`, `.lang`): strictly lowercase (`zh_cn.lang`)
 * - MC 1.13+ (`.json`): strictly lowercase (`zh_cn.json`)
 */
export function resolveLangFileName(
  targetLang: string,
  langFormat: LangFormat,
  packFormat: number,
): string {
  const normalized = targetLang.trim().toLowerCase() || "zh_cn";
  if (langFormat === "json") {
    return `${normalized}.json`;
  }
  if (packFormat <= 2) {
    const parts = normalized.split("_");
    if (parts.length === 2 && parts[0] && parts[1]) {
      return `${parts[0]}_${parts[1].toUpperCase()}.lang`;
    }
    return `${normalized}.lang`;
  }
  // MC 1.11+ (pack_format >= 3) requires strictly lowercase resource pack filenames
  return `${normalized}.lang`;
}

/**
 * Normalizes a resource pack namespace path segment.
 * MC 1.11+ (`packFormat >= 3`) requires all-lowercase ResourceLocation namespaces.
 */
export function normalizePackNamespace(namespace: string, packFormat: number): string {
  const cleaned = namespace.replace(/[^a-zA-Z0-9_.-]/g, "_");
  return packFormat >= 3 ? cleaned.toLowerCase() : cleaned;
}

function buildPackMcmetaObject(params: {
  description: string;
  packFormat: number;
  minFormat: number;
  maxFormat: number;
}): Record<string, unknown> {
  const { description, packFormat, minFormat, maxFormat } = params;

  // Case 1: Strictly MC 1.21.9+ / 26.x+ (minFormat >= 65)
  // Per Mojang 1.21.9+ spec, omit legacy supported_formats and emit min_format / max_format
  if (minFormat >= 65) {
    return {
      min_format: [minFormat, 0],
      max_format: [Math.max(maxFormat, MODERN_MAX_PACK_FORMAT), 0],
      description,
    };
  }

  // Case 2: Spans across pre-1.21.9 (<65) and 1.21.9+ (>=65) -> emit dual legacy + modern fields
  if (maxFormat >= 65) {
    const resolvedMax = Math.max(maxFormat, MODERN_MAX_PACK_FORMAT);
    return {
      pack_format: packFormat,
      supported_formats: {
        min_inclusive: minFormat,
        max_inclusive: resolvedMax,
      },
      min_format: [minFormat, 0],
      max_format: [resolvedMax, 0],
      description,
    };
  }

  // Case 3: Legacy/1.20.2–1.21.8 range (supported_formats supported by 1.20.2+ clients, ignored by <=1.20.1)
  if (maxFormat > minFormat && maxFormat >= 18) {
    return {
      pack_format: packFormat,
      supported_formats: {
        min_inclusive: minFormat,
        max_inclusive: maxFormat,
      },
      description,
    };
  }

  // Case 4: Single exact legacy pack_format (1.7–1.21.8 single version)
  return {
    pack_format: packFormat,
    description,
  };
}

export function generatePackMcmeta(params: {
  modName: string;
  modVersion: string;
  mcVersion: string;
  mcVersionRaw?: string | null;
  targetLang?: string;
  langFormat?: LangFormat;
}): PackMcmetaResult {
  const range = resolvePackFormatRange({
    mcVersion: params.mcVersion,
    mcVersionRaw: params.mcVersionRaw,
    langFormat: params.langFormat,
  });
  const langLabel =
    (params.targetLang ?? "zh_cn").toLowerCase() === "zh_cn" ? "简体中文" : params.targetLang;
  const description = `${params.modName} v${params.modVersion} ${langLabel}汉化资源包 (由 MCJPG Mod-L10n 构建)`;

  const packObj = buildPackMcmetaObject({
    description,
    packFormat: range.packFormat,
    minFormat: range.minFormat,
    maxFormat: range.maxFormat,
  });

  return {
    packMcmetaJson: `${JSON.stringify({ pack: packObj }, null, 2)}\n`,
    usesMinMaxFormat: range.usesMinMaxFormat,
    packFormat: range.packFormat,
    minFormat: range.minFormat,
    maxFormat: range.maxFormat,
    recommendedLangFormat: range.recommendedLangFormat,
  };
}

export interface BuildResourcePackInput {
  modName: string;
  modVersion: string;
  mcVersion: string;
  mcVersionRaw?: string | null;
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
    mcVersionRaw: input.mcVersionRaw,
    targetLang,
    langFormat: input.langFormat,
  });

  const format = input.langFormat ?? mcmeta.recommendedLangFormat;
  const langFileName = resolveLangFileName(targetLang, format, mcmeta.packFormat);

  const zipEntries: Zippable = {
    "pack.mcmeta": strToU8(mcmeta.packMcmetaJson),
    "CREDITS.txt": strToU8(PACK_CREDITS_TEXT),
  };

  if (input.iconBytes && input.iconBytes.byteLength > 0) {
    zipEntries["pack.png"] = input.iconBytes;
  }

  for (const [namespace, entries] of Object.entries(input.namespaces)) {
    const safeNs = normalizePackNamespace(namespace, mcmeta.packFormat);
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
  langFormat?: LangFormat;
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
  const legacyCasingBuckets = new Set<"pre111" | "111_112">();
  let langCount = 0;

  for (const item of items) {
    const loader = item.loader.toLowerCase();
    if (loader && loader !== "unknown") {
      loaderSet.add(loader);
    }
    const mc = item.mcVersion.trim();
    const resolved = resolvePackFormat(mc, item.langFormat);
    const effectiveLangFmt = item.langFormat ?? resolved.recommendedLangFormat;
    langFormats.add(effectiveLangFmt);
    if (effectiveLangFmt === "lang") {
      langCount += 1;
      legacyCasingBuckets.add(resolved.format <= 2 ? "pre111" : "111_112");
    }

    if (mc && mc.toLowerCase() !== "unknown") {
      mcVersionSet.add(mc);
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
  } else if (legacyCasingBuckets.size > 1) {
    warnings.push({
      code: "format_mismatch",
      severity: "warning",
      title: "旧版语言文件名大小写规则不同",
      detail:
        "1.7–1.10 使用 zh_CN.lang，而 1.11–1.12.2 要求全小写 zh_cn.lang，请在下方确认目标 MC 版本与实际游戏一致。",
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

  const preferLegacyDefault = items.length > 0 && langCount === items.length;
  const recommendedMcVersion =
    distinctMcVersions[0] ?? (preferLegacyDefault ? "1.12.2" : "1.21.1");
  const recommendedLangFormat = resolvePackFormat(
    recommendedMcVersion,
    preferLegacyDefault ? "lang" : "json",
  ).recommendedLangFormat;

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
  langFormat?: LangFormat;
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
  const allModsLegacy =
    input.mods.length > 0 && input.mods.every((m) => m.langFormat === "lang");
  const fallbackLangFormat: LangFormat | undefined =
    input.langFormat ?? (allModsLegacy ? "lang" : undefined);

  const range = resolvePackFormatRange({
    mcVersion: input.mcVersion,
    langFormat: fallbackLangFormat,
  });

  // If merging multiple compatible MC 1.20.2+ mods, widen supported_formats across the selected JSON mods
  let minFormat = range.minFormat;
  let maxFormat = range.maxFormat;
  const langFormat = input.langFormat ?? range.recommendedLangFormat;
  if (langFormat === "json") {
    for (const mod of input.mods) {
      const modFmt = resolvePackFormat(mod.mcVersion, mod.langFormat);
      if (!modFmt.isUnknownVersion && modFmt.recommendedLangFormat === "json") {
        if (modFmt.format >= 15 && modFmt.format < minFormat && minFormat >= 18) {
          minFormat = modFmt.format;
        }
        if (modFmt.format > maxFormat) {
          maxFormat = modFmt.format;
        }
      }
    }
    if (maxFormat >= 65) {
      maxFormat = Math.max(maxFormat, MODERN_MAX_PACK_FORMAT);
    }
  }

  const langFileName = resolveLangFileName(targetLang, langFormat, range.packFormat);

  const mergedNamespaces: Record<string, Record<string, string>> = {};
  let overwrittenKeyCount = 0;

  for (const mod of input.mods) {
    for (const [rawNs, entries] of Object.entries(mod.namespaces)) {
      const safeNs = normalizePackNamespace(rawNs, range.packFormat);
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

  const packObj = buildPackMcmetaObject({
    description,
    packFormat: range.packFormat,
    minFormat,
    maxFormat,
  });

  const packMcmetaJson = `${JSON.stringify({ pack: packObj }, null, 2)}\n`;
  const zipEntries: Zippable = {
    "pack.mcmeta": strToU8(packMcmetaJson),
    "CREDITS.txt": strToU8(PACK_CREDITS_TEXT),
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
      usesMinMaxFormat: maxFormat >= 65,
      packFormat: range.packFormat,
      minFormat,
      maxFormat,
      recommendedLangFormat: range.recommendedLangFormat,
    },
    includedFiles: Object.keys(zipEntries),
    mergedEntryCount,
    overwrittenKeyCount,
    namespaceCount: Object.keys(mergedNamespaces).length,
  };
}
