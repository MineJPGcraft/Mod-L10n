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
  const description = `${params.modName} v${params.modVersion} ${langLabel}汉化资源包 (AI 翻译 · Mod-L10n)`;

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
