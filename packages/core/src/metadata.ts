import { strFromU8 } from "fflate";
import { parse as parseToml } from "smol-toml";
import type { ModLoader } from "@mod-l10n/shared";
import { safeSelectiveUnzip, type JarManifestInspection } from "./archive";
import { parseLangFile, type LangFormat } from "./lang";

export interface ExtractedModMetadata {
  loader: ModLoader;
  modId: string;
  displayName: string;
  modVersion: string;
  mcVersion: string;
  mcVersionRaw: string | null;
  description: string | null;
  iconPath: string | null;
  iconBytes: Uint8Array | null;
  rawMeta: Record<string, unknown>;
}

export interface ExtractedLangFile {
  namespace: string;
  langCode: string;
  format: LangFormat;
  path: string;
  entries: Record<string, string>;
}

export interface ParsedModArchive {
  metadata: ExtractedModMetadata | null;
  sourceLangFiles: ExtractedLangFile[];
  existingTargetLangFiles: ExtractedLangFile[];
  manifest: JarManifestInspection;
  needsAgentFallback: boolean;
  fallbackReasons: string[];
}

const METADATA_CANDIDATE_PATHS = new Set([
  "META-INF/neoforge.mods.toml",
  "META-INF/mods.toml",
  "fabric.mod.json",
  "quilt.mod.json",
  "mcmod.info",
]);

const LANG_FILE_REGEX = /^assets\/([^/]+)\/lang\/([a-z0-9_-]+)\.(json|lang)$/i;

/**
 * Extracts a clean primary Minecraft version string (e.g. "1.21.1", "1.21.10", "26.1")
 * from Maven/SemVer range syntax like "[1.21.1,1.22)", ">=1.20.1 <1.21", "~1.21.4".
 */
export function normalizeMcVersion(raw: string | null | undefined): string {
  if (!raw) return "unknown";
  const match = raw.match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
  return match?.[1] ?? "unknown";
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

function parseForgeLikeToml(
  tomlText: string,
  loader: "neoforge" | "forge",
): ExtractedModMetadata | null {
  try {
    const parsed = parseToml(tomlText) as Record<string, unknown>;
    const mods = Array.isArray(parsed.mods)
      ? (parsed.mods as Record<string, unknown>[])
      : [];
    const firstMod = mods[0];
    if (!firstMod) return null;

    const modId = asString(firstMod.modId);
    if (!modId) return null;

    const displayName = asString(firstMod.displayName) ?? modId;
    const modVersion = asString(firstMod.version) ?? "0.0.0";
    const description = asString(firstMod.description);
    const iconPath = asString(firstMod.logoFile);

    // Search [[dependencies.<modId>]] or [[dependencies]] for modId === "minecraft"
    let mcVersionRaw: string | null = null;
    const deps = parsed.dependencies as Record<string, unknown> | unknown[] | undefined;
    const depLists: Record<string, unknown>[] = [];
    if (Array.isArray(deps)) {
      depLists.push(...(deps as Record<string, unknown>[]));
    } else if (deps && typeof deps === "object") {
      for (const val of Object.values(deps)) {
        if (Array.isArray(val)) {
          depLists.push(...(val as Record<string, unknown>[]));
        }
      }
    }
    for (const dep of depLists) {
      if (asString(dep.modId)?.toLowerCase() === "minecraft") {
        mcVersionRaw = asString(dep.versionRange);
        break;
      }
    }

    return {
      loader,
      modId,
      displayName,
      modVersion,
      mcVersion: normalizeMcVersion(mcVersionRaw),
      mcVersionRaw,
      description,
      iconPath,
      iconBytes: null,
      rawMeta: parsed,
    };
  } catch {
    return null;
  }
}

function parseFabricJson(jsonText: string): ExtractedModMetadata | null {
  try {
    const parsed = JSON.parse(jsonText.replace(/^\uFEFF/, "")) as Record<string, unknown>;
    const modId = asString(parsed.id);
    if (!modId) return null;

    const displayName = asString(parsed.name) ?? modId;
    const modVersion = asString(parsed.version) ?? "0.0.0";
    const description = asString(parsed.description);

    let iconPath: string | null = null;
    if (typeof parsed.icon === "string") {
      iconPath = parsed.icon;
    } else if (parsed.icon && typeof parsed.icon === "object") {
      const icons = Object.entries(parsed.icon as Record<string, unknown>);
      const sorted = icons.sort((a, b) => Number(b[0]) - Number(a[0]));
      iconPath = asString(sorted[0]?.[1]);
    }

    const depends = parsed.depends as Record<string, unknown> | undefined;
    const rawMc = depends?.minecraft;
    const mcVersionRaw = Array.isArray(rawMc)
      ? asString(rawMc[0])
      : asString(rawMc);

    return {
      loader: "fabric",
      modId,
      displayName,
      modVersion,
      mcVersion: normalizeMcVersion(mcVersionRaw),
      mcVersionRaw,
      description,
      iconPath,
      iconBytes: null,
      rawMeta: parsed,
    };
  } catch {
    return null;
  }
}

function parseQuiltJson(jsonText: string): ExtractedModMetadata | null {
  try {
    const parsed = JSON.parse(jsonText.replace(/^\uFEFF/, "")) as Record<string, unknown>;
    const ql = parsed.quilt_loader as Record<string, unknown> | undefined;
    if (!ql) return null;

    const modId = asString(ql.id);
    if (!modId) return null;

    const meta = (ql.metadata ?? {}) as Record<string, unknown>;
    const displayName = asString(meta.name) ?? modId;
    const modVersion = asString(ql.version) ?? "0.0.0";
    const description = asString(meta.description);
    const iconPath =
      typeof meta.icon === "string"
        ? meta.icon
        : meta.icon && typeof meta.icon === "object"
          ? asString(Object.values(meta.icon as Record<string, unknown>)[0])
          : null;

    let mcVersionRaw: string | null = null;
    if (Array.isArray(ql.depends)) {
      for (const dep of ql.depends as unknown[]) {
        if (dep && typeof dep === "object") {
          const obj = dep as Record<string, unknown>;
          if (asString(obj.id) === "minecraft") {
            mcVersionRaw = asString(obj.versions);
            break;
          }
        }
      }
    }

    return {
      loader: "quilt",
      modId,
      displayName,
      modVersion,
      mcVersion: normalizeMcVersion(mcVersionRaw),
      mcVersionRaw,
      description,
      iconPath,
      iconBytes: null,
      rawMeta: parsed,
    };
  } catch {
    return null;
  }
}

function parseLegacyMcmodInfo(jsonText: string): ExtractedModMetadata | null {
  try {
    const raw = JSON.parse(jsonText.replace(/^\uFEFF/, "")) as unknown;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).modList)
        ? ((raw as Record<string, unknown>).modList as unknown[])
        : [];
    const first = list[0] as Record<string, unknown> | undefined;
    if (!first) return null;
    const modId = asString(first.modid);
    if (!modId) return null;
    const mcVersionRaw = asString(first.mcversion);
    return {
      loader: "forge",
      modId,
      displayName: asString(first.name) ?? modId,
      modVersion: asString(first.version) ?? "0.0.0",
      mcVersion: normalizeMcVersion(mcVersionRaw),
      mcVersionRaw,
      description: asString(first.description),
      iconPath: asString(first.logoFile),
      iconBytes: null,
      rawMeta: first,
    };
  } catch {
    return null;
  }
}

/**
 * Inspects a Minecraft Mod .jar archive safely, extracting loader metadata,
 * optional mod icon, and all standard English / target language files.
 */
export function parseModArchive(
  archiveBytes: Uint8Array,
  targetLang = "zh_cn",
): ParsedModArchive {
  const normalizedTarget = targetLang.toLowerCase();

  // Pass 1: Extract metadata & language files (and record icon candidates)
  const { files, manifest } = safeSelectiveUnzip(archiveBytes, (entryName) => {
    if (METADATA_CANDIDATE_PATHS.has(entryName)) return true;
    if (LANG_FILE_REGEX.test(entryName)) return true;
    if (entryName.toLowerCase().endsWith(".png") && !entryName.includes("/textures/")) {
      // Root-level or asset icon pngs (typically tiny)
      return true;
    }
    return false;
  });

  // Resolve metadata by loader priority: NeoForge -> Forge -> Fabric -> Quilt -> legacy mcmod.info
  let metadata: ExtractedModMetadata | null = null;
  if (files["META-INF/neoforge.mods.toml"]) {
    metadata = parseForgeLikeToml(strFromU8(files["META-INF/neoforge.mods.toml"]), "neoforge");
  }
  if (!metadata && files["META-INF/mods.toml"]) {
    metadata = parseForgeLikeToml(strFromU8(files["META-INF/mods.toml"]), "forge");
  }
  if (!metadata && files["fabric.mod.json"]) {
    metadata = parseFabricJson(strFromU8(files["fabric.mod.json"]));
  }
  if (!metadata && files["quilt.mod.json"]) {
    metadata = parseQuiltJson(strFromU8(files["quilt.mod.json"]));
  }
  if (!metadata && files["mcmod.info"]) {
    metadata = parseLegacyMcmodInfo(strFromU8(files["mcmod.info"]));
  }

  // Attach icon bytes if we extracted them
  if (metadata?.iconPath) {
    const cleanIconPath = metadata.iconPath.replace(/^\/+/, "");
    const foundIcon =
      files[cleanIconPath] ??
      files[`assets/${metadata.modId}/${cleanIconPath}`];
    if (foundIcon && foundIcon.byteLength <= 2 * 1024 * 1024) {
      metadata.iconBytes = foundIcon;
    }
  }

  const fallbackReasons: string[] = [];
  if (!metadata) {
    fallbackReasons.push("未能在标准路径解析到 Mod 元数据（neoforge.mods.toml / mods.toml / fabric.mod.json / quilt.mod.json）");
  }

  // Extract language files
  const sourceLangFiles: ExtractedLangFile[] = [];
  const existingTargetLangFiles: ExtractedLangFile[] = [];
  let brokenLangFileCount = 0;

  for (const [entryPath, rawBytes] of Object.entries(files)) {
    const match = entryPath.match(LANG_FILE_REGEX);
    if (!match) continue;
    const namespace = match[1]!;
    const langCode = match[2]!.toLowerCase();
    const format = match[3]!.toLowerCase() as LangFormat;

    if (langCode !== "en_us" && langCode !== normalizedTarget) {
      continue;
    }

    try {
      const entries = parseLangFile(strFromU8(rawBytes), format);
      const item: ExtractedLangFile = {
        namespace,
        langCode,
        format,
        path: entryPath,
        entries,
      };
      if (langCode === "en_us") {
        sourceLangFiles.push(item);
      } else {
        existingTargetLangFiles.push(item);
      }
    } catch (err) {
      brokenLangFileCount += 1;
      fallbackReasons.push(
        `语言文件解析失败 (${entryPath}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const totalSourceEntries = sourceLangFiles.reduce(
    (sum, lf) => sum + Object.keys(lf.entries).length,
    0,
  );

  if (sourceLangFiles.length === 0 || totalSourceEntries === 0) {
    if (manifest.nestedJars.length > 0) {
      fallbackReasons.push(
        `未在顶层发现 en_us 语言文件，但检测到 ${manifest.nestedJars.length} 个嵌套 JAR`,
      );
    } else if (manifest.nonStandardLocalizationPaths.length > 0) {
      fallbackReasons.push(
        `未发现标准 en_us 语言文件，但检测到 ${manifest.nonStandardLocalizationPaths.length} 个非标准本地化/手册文件`,
      );
    } else {
      fallbackReasons.push("未发现标准 assets/<namespace>/lang/en_us.(json|lang) 语言文件");
    }
  }

  const needsAgentFallback =
    brokenLangFileCount > 0 || sourceLangFiles.length === 0 || totalSourceEntries === 0;

  return {
    metadata,
    sourceLangFiles,
    existingTargetLangFiles,
    manifest,
    needsAgentFallback,
    fallbackReasons,
  };
}
