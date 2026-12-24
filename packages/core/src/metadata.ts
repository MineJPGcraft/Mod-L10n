import { strFromU8 } from "fflate";
import { parse as parseToml } from "smol-toml";
import type { ModLoader } from "@mod-l10n/shared";
import { safeSelectiveUnzip, type JarManifestInspection } from "./archive";
import { parseLangFile, type LangFormat } from "./lang";
import { shouldSkipTranslation } from "./placeholders";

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

export type ArchiveDetectedKind =
  | "mod"
  | "resource_pack"
  | "shader_pack"
  | "modpack"
  | "server_plugin"
  | "non_mod_jar"
  | "unknown_archive";

export interface ModArchiveValidation {
  isModArchive: boolean;
  detectedKind: ArchiveDetectedKind;
  hasTranslatableContent: boolean;
  reason: string | null;
}

export interface BuiltinTranslationEvaluation {
  isValid: boolean;
  targetLang: string;
  entryCount: number;
  sourceTranslatableCount: number;
  matchedCount: number;
  cjkCount: number;
  coverageRatio: number;
  cjkRatio: number;
  sourceNamespaces: Record<string, Record<string, string>>;
  namespaces: Record<string, Record<string, string>>;
  reason: string;
}

export interface ParsedModArchive {
  metadata: ExtractedModMetadata | null;
  sourceLangFiles: ExtractedLangFile[];
  existingTargetLangFiles: ExtractedLangFile[];
  builtinTranslation: BuiltinTranslationEvaluation | null;
  modValidation: ModArchiveValidation;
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
  "META-INF/MANIFEST.MF",
]);

const EXTRA_MOD_METADATA_PATHS = new Set([
  "litemod.json",
  "riftmod.json",
  "META-INF/jarjar/metadata.json",
  "META-INF/accesstransformer.cfg",
  "META-INF/fml_cache_annotation.json",
]);

const SERVER_PLUGIN_MARKERS = new Set([
  "plugin.yml",
  "paper-plugin.yml",
  "bungee.yml",
  "velocity-plugin.json",
]);

const LANG_FILE_REGEX = /^assets\/([^/]+)\/lang\/([a-z0-9_-]+)\.(json|lang)$/i;
const ANY_LANG_LIKE_FILE_REGEX =
  /(?:^|\/)lang\/[^/]+\.(?:json|lang|properties|ya?ml|toml)$/i;
const MIXIN_CONFIG_REGEX = /(?:^|\/)(?:mixins\.[^/]+|[^/]+\.mixins|[^/]+-refmap)\.json$/i;
const HAS_CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const MOD_MANIFEST_MARKER_REGEX =
  /^(?:FMLCorePlugin|FMLModType|TweakClass|Fabric-Loom-Version|MixinConfigs|ModType|NeoForge)/im;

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

/**
 * Checks whether a mod version string is an unresolved build placeholder or generic default
 * (such as Forge/NeoForge `${file.jarVersion}`, `@VERSION@`, `0.0.0`, or `unknown`).
 */
export function isReliableModVersion(version: string | null | undefined): boolean {
  const v = version?.trim();
  if (!v) return false;
  if (/\$\{[^}]+\}/.test(v) || /@[^@\s]+@/.test(v)) return false;
  const lower = v.toLowerCase();
  if (lower === "0.0.0" || lower === "unknown" || lower === "none" || lower === "null") {
    return false;
  }
  return true;
}

/**
 * Parses a JAR `META-INF/MANIFEST.MF` file into lowercased header keys,
 * unfolding standard JAR continuation lines (lines beginning with a single space).
 */
export function parseJarManifestHeaders(manifestText: string | null): Map<string, string> {
  const headers = new Map<string, string>();
  if (!manifestText) return headers;

  const unfoldedLines: string[] = [];
  for (const rawLine of manifestText.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!rawLine.trim()) {
      continue;
    }
    if (rawLine.startsWith(" ") && unfoldedLines.length > 0) {
      unfoldedLines[unfoldedLines.length - 1] += rawLine.slice(1);
    } else {
      unfoldedLines.push(rawLine);
    }
  }

  for (const line of unfoldedLines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    if (key && val && !headers.has(key)) {
      headers.set(key, val);
    }
  }
  return headers;
}

function resolveModVersionWithManifest(
  rawVersion: string | null,
  manifestHeaders: Map<string, string>,
): string {
  if (rawVersion && isReliableModVersion(rawVersion)) {
    return rawVersion;
  }

  const candidates = [
    manifestHeaders.get("implementation-version"),
    manifestHeaders.get("bundle-version"),
    manifestHeaders.get("specification-version"),
  ];
  for (const candidate of candidates) {
    if (candidate && isReliableModVersion(candidate)) {
      return candidate;
    }
  }

  return rawVersion && !/\$\{[^}]+\}|@[^@\s]+@/.test(rawVersion) ? rawVersion : "0.0.0";
}

function parseForgeLikeToml(
  tomlText: string,
  loader: "neoforge" | "forge",
  manifestHeaders: Map<string, string>,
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
    const modVersion = resolveModVersionWithManifest(asString(firstMod.version), manifestHeaders);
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
      ? rawMc
          .map((item) => asString(item))
          .filter((item): item is string => Boolean(item))
          .join(" ") || null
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
            mcVersionRaw = Array.isArray(obj.versions)
              ? obj.versions
                  .map((item) => asString(item))
                  .filter((item): item is string => Boolean(item))
                  .join(" ") || null
              : asString(obj.versions);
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

function parseLegacyMcmodInfo(
  jsonText: string,
  manifestHeaders: Map<string, string>,
): ExtractedModMetadata | null {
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
      modVersion: resolveModVersionWithManifest(asString(first.version), manifestHeaders),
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
 * Evaluates whether a mod's built-in target language files (e.g. zh_cn.json / zh_CN.lang)
 * represent a valid, substantially complete translation that can be extracted directly
 * without calling an AI model.
 */
export function evaluateExistingTargetTranslation(
  sourceLangFiles: ExtractedLangFile[],
  existingTargetLangFiles: ExtractedLangFile[],
  targetLang = "zh_cn",
): BuiltinTranslationEvaluation | null {
  if (existingTargetLangFiles.length === 0) {
    return null;
  }

  const normalizedTarget = targetLang.toLowerCase();
  const requiresCjk = normalizedTarget.startsWith("zh");

  const sourceNamespaces: Record<string, Record<string, string>> = {};
  for (const lf of sourceLangFiles) {
    sourceNamespaces[lf.namespace] = {
      ...(sourceNamespaces[lf.namespace] ?? {}),
      ...lf.entries,
    };
  }

  const rawTargetNamespaces: Record<string, Record<string, string>> = {};
  for (const lf of existingTargetLangFiles) {
    const existing = rawTargetNamespaces[lf.namespace] ?? {};
    for (const [k, v] of Object.entries(lf.entries)) {
      if (typeof v === "string" && v.trim().length > 0) {
        existing[k] = v;
      }
    }
    if (Object.keys(existing).length > 0) {
      rawTargetNamespaces[lf.namespace] = existing;
    }
  }

  const rawTargetTotal = Object.values(rawTargetNamespaces).reduce(
    (sum, map) => sum + Object.keys(map).length,
    0,
  );
  if (rawTargetTotal === 0) {
    return {
      isValid: false,
      targetLang: normalizedTarget,
      entryCount: 0,
      sourceTranslatableCount: 0,
      matchedCount: 0,
      cjkCount: 0,
      coverageRatio: 0,
      cjkRatio: 0,
      sourceNamespaces,
      namespaces: {},
      reason: "内置目标语言文件为空",
    };
  }

  let sourceTranslatableCount = 0;
  let matchedCount = 0;
  let cjkCount = 0;

  for (const [ns, entries] of Object.entries(sourceNamespaces)) {
    const targetMap = rawTargetNamespaces[ns];
    for (const [key, srcVal] of Object.entries(entries)) {
      if (shouldSkipTranslation(srcVal)) {
        continue;
      }
      sourceTranslatableCount += 1;
      const targetVal = targetMap?.[key];
      if (typeof targetVal === "string" && targetVal.trim().length > 0) {
        matchedCount += 1;
        if (!requiresCjk || HAS_CJK_REGEX.test(targetVal)) {
          cjkCount += 1;
        }
      }
    }
  }

  // Case 1: Source en_us exists with translatable entries -> verify coverage & CJK ratio
  if (sourceTranslatableCount > 0) {
    const coverageRatio = matchedCount / sourceTranslatableCount;
    const cjkRatio = matchedCount > 0 ? cjkCount / matchedCount : 0;
    const isValid = coverageRatio >= 0.8 && cjkCount >= 1 && (!requiresCjk || cjkRatio >= 0.5);

    const mergedNamespaces: Record<string, Record<string, string>> = {};
    const allNamespaces = new Set([
      ...Object.keys(sourceNamespaces),
      ...Object.keys(rawTargetNamespaces),
    ]);
    let entryCount = 0;
    for (const ns of allNamespaces) {
      const merged = {
        ...(sourceNamespaces[ns] ?? {}),
        ...(rawTargetNamespaces[ns] ?? {}),
      };
      if (Object.keys(merged).length > 0) {
        mergedNamespaces[ns] = merged;
        entryCount += Object.keys(merged).length;
      }
    }

    const reason = isValid
      ? `检测到有效内置中文翻译（覆盖率 ${Math.round(coverageRatio * 100)}%，含中文词条 ${cjkCount} 条）`
      : coverageRatio < 0.8
        ? `内置中文覆盖率不足（${Math.round(coverageRatio * 100)}% < 80%），将继续 AI 汉化`
        : `内置中文未包含足够有效中文译文（中文占比 ${Math.round(cjkRatio * 100)}%），将继续 AI 汉化`;

    return {
      isValid,
      targetLang: normalizedTarget,
      entryCount,
      sourceTranslatableCount,
      matchedCount,
      cjkCount,
      coverageRatio,
      cjkRatio,
      sourceNamespaces,
      namespaces: mergedNamespaces,
      reason,
    };
  }

  // Case 2: No translatable en_us entries (e.g. Chinese-author mod shipping only zh_cn)
  let onlyTargetMatched = 0;
  let onlyTargetCjk = 0;
  for (const entries of Object.values(rawTargetNamespaces)) {
    for (const val of Object.values(entries)) {
      if (shouldSkipTranslation(val)) continue;
      onlyTargetMatched += 1;
      if (!requiresCjk || HAS_CJK_REGEX.test(val)) {
        onlyTargetCjk += 1;
      }
    }
  }

  const cjkRatio = onlyTargetMatched > 0 ? onlyTargetCjk / onlyTargetMatched : 0;
  const isValid =
    onlyTargetMatched >= 1 && onlyTargetCjk >= 1 && (!requiresCjk || cjkRatio >= 0.5);
  const fallbackSourceNamespaces =
    Object.keys(sourceNamespaces).length > 0 ? sourceNamespaces : rawTargetNamespaces;

  return {
    isValid,
    targetLang: normalizedTarget,
    entryCount: rawTargetTotal,
    sourceTranslatableCount: 0,
    matchedCount: onlyTargetMatched,
    cjkCount: onlyTargetCjk,
    coverageRatio: isValid ? 1 : 0,
    cjkRatio,
    sourceNamespaces: fallbackSourceNamespaces,
    namespaces: rawTargetNamespaces,
    reason: isValid
      ? `检测到模组已内置有效简体中文翻译（共 ${rawTargetTotal} 条词条）`
      : "内置中文文件不包含有效中文译文",
  };
}

function classifyModArchive(params: {
  metadata: ExtractedModMetadata | null;
  manifest: JarManifestInspection;
  manifestMfText: string | null;
  sourceLangFiles: ExtractedLangFile[];
  existingTargetLangFiles: ExtractedLangFile[];
  brokenSourceLangFileCount: number;
}): ModArchiveValidation {
  const {
    metadata,
    manifest,
    manifestMfText,
    sourceLangFiles,
    existingTargetLangFiles,
    brokenSourceLangFileCount,
  } = params;

  const entrySet = new Set(manifest.entryNames);
  const lowerEntries = manifest.entryNames.map((n) => n.toLowerCase());

  const hasClassFiles = lowerEntries.some((n) => n.endsWith(".class"));
  const hasStandardMetaFile =
    metadata !== null ||
    manifest.entryNames.some(
      (n) => METADATA_CANDIDATE_PATHS.has(n) && n !== "META-INF/MANIFEST.MF",
    );
  const hasExtraModMarker =
    manifest.nestedJars.length > 0 ||
    manifest.entryNames.some((n) => EXTRA_MOD_METADATA_PATHS.has(n) || MIXIN_CONFIG_REGEX.test(n)) ||
    Boolean(manifestMfText && MOD_MANIFEST_MARKER_REGEX.test(manifestMfText));

  const hasAnyStandardAssetsLang = manifest.entryNames.some((n) => LANG_FILE_REGEX.test(n));
  const hasAnyLangLikeFile = manifest.entryNames.some((n) => ANY_LANG_LIKE_FILE_REGEX.test(n));

  const hasTranslatableContent =
    sourceLangFiles.some((lf) => Object.keys(lf.entries).length > 0) ||
    existingTargetLangFiles.some((lf) => Object.keys(lf.entries).length > 0) ||
    brokenSourceLangFileCount > 0 ||
    manifest.nestedJars.length > 0 ||
    manifest.nonStandardLocalizationPaths.length > 0 ||
    hasAnyStandardAssetsLang ||
    hasAnyLangLikeFile;

  // 1. Definitive Minecraft Mod indicators
  if (hasStandardMetaFile || hasExtraModMarker) {
    return {
      isModArchive: true,
      detectedKind: "mod",
      hasTranslatableContent,
      reason: null,
    };
  }

  // 2. Legacy / minimal mod without metadata descriptor: must have Java .class files AND MC assets/lang
  if (hasClassFiles && (hasAnyStandardAssetsLang || manifest.nonStandardLocalizationPaths.length > 0)) {
    return {
      isModArchive: true,
      detectedKind: "mod",
      hasTranslatableContent,
      reason: null,
    };
  }

  // 3. Identify common non-mod Minecraft / generic archives to give clear user feedback
  const isModpack =
    entrySet.has("modrinth.index.json") ||
    (entrySet.has("manifest.json") &&
      lowerEntries.some((n) => n.startsWith("overrides/") || n === "modlist.html"));
  if (isModpack) {
    return {
      isModArchive: false,
      detectedKind: "modpack",
      hasTranslatableContent: false,
      reason: "检测到上传的是整合包压缩文件而非单个模组，请解压后上传具体的模组 .jar 文件",
    };
  }

  const isServerPlugin = lowerEntries.some((n) => SERVER_PLUGIN_MARKERS.has(n));
  if (isServerPlugin) {
    return {
      isModArchive: false,
      detectedKind: "server_plugin",
      hasTranslatableContent: false,
      reason: "检测到上传的是服务端插件（如 Spigot/Paper/Velocity 插件），并非客户端模组，不支持打包为客户端资源包",
    };
  }

  const hasPackMcmeta = lowerEntries.some(
    (n) => n === "pack.mcmeta" || /^[^/]+\/pack\.mcmeta$/.test(n),
  );
  if (hasPackMcmeta && !hasClassFiles) {
    return {
      isModArchive: false,
      detectedKind: "resource_pack",
      hasTranslatableContent: false,
      reason: "检测到上传的是 Minecraft 资源包或数据包（含 pack.mcmeta 但不含模组代码与元数据），请上传模组 .jar 文件",
    };
  }

  const isShaderPack =
    !hasClassFiles &&
    lowerEntries.some(
      (n) =>
        /(?:^|\/)shaders\/.+\.(?:fsh|vsh|gsh|csh|glsl|properties)$/.test(n) ||
        /(?:^|\/)shaders\.properties$/.test(n),
    );
  if (isShaderPack) {
    return {
      isModArchive: false,
      detectedKind: "shader_pack",
      hasTranslatableContent: false,
      reason: "检测到上传的是 Minecraft 光影包而非模组文件，请上传模组 .jar 文件",
    };
  }

  if (hasClassFiles) {
    return {
      isModArchive: false,
      detectedKind: "non_mod_jar",
      hasTranslatableContent: false,
      reason: "该 JAR 文件未包含 Minecraft 模组元数据或语言资源，看起来是普通 Java 库而非 Minecraft 模组",
    };
  }

  return {
    isModArchive: false,
    detectedKind: "unknown_archive",
    hasTranslatableContent: false,
    reason: "未检测到有效的 Minecraft 模组结构（缺少 fabric.mod.json、mods.toml 等模组元数据），请确认上传的是正确的模组 .jar 文件",
  };
}

/**
 * Inspects a Minecraft Mod .jar archive safely, extracting loader metadata,
 * optional mod icon, standard English / target language files, built-in target
 * translation validity, and whether the archive is actually a Minecraft mod.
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

  const manifestMfText = files["META-INF/MANIFEST.MF"]
    ? strFromU8(files["META-INF/MANIFEST.MF"])
    : null;
  const manifestHeaders = parseJarManifestHeaders(manifestMfText);

  // Resolve metadata by loader priority: NeoForge -> Forge -> Fabric -> Quilt -> legacy mcmod.info
  let metadata: ExtractedModMetadata | null = null;
  if (files["META-INF/neoforge.mods.toml"]) {
    metadata = parseForgeLikeToml(
      strFromU8(files["META-INF/neoforge.mods.toml"]),
      "neoforge",
      manifestHeaders,
    );
  }
  if (!metadata && files["META-INF/mods.toml"]) {
    metadata = parseForgeLikeToml(
      strFromU8(files["META-INF/mods.toml"]),
      "forge",
      manifestHeaders,
    );
  }
  if (!metadata && files["fabric.mod.json"]) {
    metadata = parseFabricJson(strFromU8(files["fabric.mod.json"]));
  }
  if (!metadata && files["quilt.mod.json"]) {
    metadata = parseQuiltJson(strFromU8(files["quilt.mod.json"]));
  }
  if (!metadata && files["mcmod.info"]) {
    metadata = parseLegacyMcmodInfo(strFromU8(files["mcmod.info"]), manifestHeaders);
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
  let brokenSourceLangFileCount = 0;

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
      if (langCode === "en_us") {
        brokenSourceLangFileCount += 1;
        fallbackReasons.push(
          `源语言文件解析失败 (${entryPath}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  const modValidation = classifyModArchive({
    metadata,
    manifest,
    manifestMfText,
    sourceLangFiles,
    existingTargetLangFiles,
    brokenSourceLangFileCount,
  });

  const builtinTranslation = modValidation.isModArchive
    ? evaluateExistingTargetTranslation(sourceLangFiles, existingTargetLangFiles, targetLang)
    : null;

  const totalSourceEntries = sourceLangFiles.reduce(
    (sum, lf) => sum + Object.keys(lf.entries).length,
    0,
  );

  if (
    modValidation.isModArchive &&
    !builtinTranslation?.isValid &&
    (sourceLangFiles.length === 0 || totalSourceEntries === 0)
  ) {
    if (manifest.nestedJars.length > 0) {
      fallbackReasons.push(
        `未在顶层发现 en_us 语言文件，但检测到 ${manifest.nestedJars.length} 个嵌套 JAR`,
      );
    } else if (manifest.nonStandardLocalizationPaths.length > 0) {
      fallbackReasons.push(
        `未发现标准 en_us 语言文件，但检测到 ${manifest.nonStandardLocalizationPaths.length} 个非标准本地化/手册文件`,
      );
    } else if (modValidation.hasTranslatableContent) {
      fallbackReasons.push("未发现标准 assets/<namespace>/lang/en_us.(json|lang) 语言文件，但检测到其他语言相关文件");
    } else {
      fallbackReasons.push("该模组未包含任何语言或本地化文本文件");
    }
  }

  // Only invoke agent fallback when the archive IS a real mod, does NOT already have a valid
  // built-in target translation, AND has some localizable/nested/broken content worth exploring.
  const needsAgentFallback =
    modValidation.isModArchive &&
    !builtinTranslation?.isValid &&
    modValidation.hasTranslatableContent &&
    (brokenSourceLangFileCount > 0 || sourceLangFiles.length === 0 || totalSourceEntries === 0);

  return {
    metadata,
    sourceLangFiles,
    existingTargetLangFiles,
    builtinTranslation,
    modValidation,
    manifest,
    needsAgentFallback,
    fallbackReasons,
  };
}

export interface CrossFormatReuseCheck {
  compatible: boolean;
  coverageRatio: number;
  matchedKeys: number;
  incomingKeys: number;
  existingKeys: number;
}

function collectNormalizedLangKeys(
  namespaces: Record<string, Record<string, string>>,
): Set<string> {
  const keys = new Set<string>();
  for (const [ns, entries] of Object.entries(namespaces)) {
    const normalizedNs = ns.trim().toLowerCase();
    for (const key of Object.keys(entries ?? {})) {
      keys.add(`${normalizedNs}::${key}`);
    }
  }
  return keys;
}

/**
 * Checks whether an existing translated artifact's key set sufficiently covers
 * an incoming mod archive's language keys when reusing across `.lang` and `.json`
 * formats (e.g. Forge 1.12.2 vs Fabric 1.20.6 for the same mod release).
 *
 * Namespace casing is normalized (e.g. `XaeroWorldMap` === `xaeroworldmap`) so
 * pre-1.11 mixed-case namespaces match modern lowercase namespaces cleanly.
 */
export function evaluateCrossFormatKeyCompatibility(params: {
  incomingNamespaces: Record<string, Record<string, string>>;
  existingNamespaces: Record<string, Record<string, string>>;
  minCoverageRatio?: number;
}): CrossFormatReuseCheck {
  const minCoverageRatio = params.minCoverageRatio ?? 0.85;
  const incomingSet = collectNormalizedLangKeys(params.incomingNamespaces);
  const existingSet = collectNormalizedLangKeys(params.existingNamespaces);

  const incomingKeys = incomingSet.size;
  const existingKeys = existingSet.size;

  if (incomingKeys === 0 || existingKeys === 0) {
    return {
      compatible: false,
      coverageRatio: 0,
      matchedKeys: 0,
      incomingKeys,
      existingKeys,
    };
  }

  let matchedKeys = 0;
  for (const k of incomingSet) {
    if (existingSet.has(k)) {
      matchedKeys += 1;
    }
  }

  const coverageRatio = matchedKeys / incomingKeys;
  return {
    compatible: coverageRatio >= minCoverageRatio,
    coverageRatio,
    matchedKeys,
    incomingKeys,
    existingKeys,
  };
}
