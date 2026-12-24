export interface McResourcePackTarget {
  /** Representative Minecraft version passed to download / merge APIs */
  value: string;
  /** Human-friendly version range label shown in the selector */
  label: string;
  /** Short format badge describing pack_format & lang format */
  formatHint: string;
  /** Underlying language file format expected by this MC version */
  langFormat: "json" | "lang";
}

/**
 * Curated list of Minecraft client versions grouped by resource pack format,
 * ordered newest-first. Shared by single-mod download and multi-mod pack merger.
 */
export const MC_RESOURCE_PACK_TARGETS: readonly McResourcePackTarget[] = [
  { value: "26.4", label: "MC 26.4+", formatHint: "format 104 · JSON", langFormat: "json" },
  { value: "26.3", label: "MC 26.3", formatHint: "format 97 · JSON", langFormat: "json" },
  { value: "26.2", label: "MC 26.2", formatHint: "format 88 · JSON", langFormat: "json" },
  { value: "26.1", label: "MC 26.1", formatHint: "format 84 · JSON", langFormat: "json" },
  { value: "1.21.11", label: "MC 1.21.11", formatHint: "format 75 · JSON", langFormat: "json" },
  { value: "1.21.10", label: "MC 1.21.9 – 1.21.10", formatHint: "format 69 · JSON", langFormat: "json" },
  { value: "1.21.8", label: "MC 1.21.7 – 1.21.8", formatHint: "format 64 · JSON", langFormat: "json" },
  { value: "1.21.6", label: "MC 1.21.6", formatHint: "format 63 · JSON", langFormat: "json" },
  { value: "1.21.5", label: "MC 1.21.5", formatHint: "format 55 · JSON", langFormat: "json" },
  { value: "1.21.4", label: "MC 1.21.4", formatHint: "format 46 · JSON", langFormat: "json" },
  { value: "1.21.3", label: "MC 1.21.2 – 1.21.3", formatHint: "format 42 · JSON", langFormat: "json" },
  { value: "1.21.1", label: "MC 1.21 – 1.21.1", formatHint: "format 34 · JSON", langFormat: "json" },
  { value: "1.20.6", label: "MC 1.20.5 – 1.20.6", formatHint: "format 32 · JSON", langFormat: "json" },
  { value: "1.20.4", label: "MC 1.20.3 – 1.20.4", formatHint: "format 22 · JSON", langFormat: "json" },
  { value: "1.20.2", label: "MC 1.20.2", formatHint: "format 18 · JSON", langFormat: "json" },
  { value: "1.20.1", label: "MC 1.20 – 1.20.1", formatHint: "format 15 · JSON", langFormat: "json" },
  { value: "1.19.4", label: "MC 1.19.4", formatHint: "format 13 · JSON", langFormat: "json" },
  { value: "1.19.3", label: "MC 1.19.3", formatHint: "format 12 · JSON", langFormat: "json" },
  { value: "1.19.2", label: "MC 1.19 – 1.19.2", formatHint: "format 9 · JSON", langFormat: "json" },
  { value: "1.18.2", label: "MC 1.18 – 1.18.2", formatHint: "format 8 · JSON", langFormat: "json" },
  { value: "1.17.1", label: "MC 1.17 – 1.17.1", formatHint: "format 7 · JSON", langFormat: "json" },
  { value: "1.16.5", label: "MC 1.16.2 – 1.16.5", formatHint: "format 6 · JSON", langFormat: "json" },
  { value: "1.15.2", label: "MC 1.15 – 1.16.1", formatHint: "format 5 · JSON", langFormat: "json" },
  { value: "1.14.4", label: "MC 1.13 – 1.14.4", formatHint: "format 4 · JSON", langFormat: "json" },
  { value: "1.12.2", label: "MC 1.11 – 1.12.2", formatHint: "format 3 · zh_cn.lang", langFormat: "lang" },
  { value: "1.10.2", label: "MC 1.9 – 1.10.2", formatHint: "format 2 · zh_CN.lang", langFormat: "lang" },
  { value: "1.7.10", label: "MC 1.7 – 1.8.9", formatHint: "format 1 · zh_CN.lang", langFormat: "lang" },
];

/**
 * Maps an arbitrary Minecraft version string (e.g. "1.21.0", "1.16.4", "26.4", "unknown")
 * to the matching representative target option in `MC_RESOURCE_PACK_TARGETS`.
 */
export function resolveDefaultTargetMcVersion(
  mcVersion?: string | null,
  langFormat?: "json" | "lang",
): string {
  const raw = mcVersion?.trim() ?? "";
  const m = raw.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) {
    return langFormat === "lang" ? "1.12.2" : "1.21.1";
  }

  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = m[3] ? Number(m[3]) : 0;

  if (major >= 26) {
    if (major > 26 || minor >= 4) return "26.4";
    if (minor === 3) return "26.3";
    if (minor === 2) return "26.2";
    return "26.1";
  }

  if (major === 1) {
    if (minor > 21 || (minor === 21 && patch >= 11)) return "1.21.11";
    if (minor === 21) {
      if (patch >= 9) return "1.21.10";
      if (patch >= 7) return "1.21.8";
      if (patch === 6) return "1.21.6";
      if (patch === 5) return "1.21.5";
      if (patch === 4) return "1.21.4";
      if (patch >= 2) return "1.21.3";
      return "1.21.1";
    }
    if (minor === 20) {
      if (patch >= 5) return "1.20.6";
      if (patch >= 3) return "1.20.4";
      if (patch === 2) return "1.20.2";
      return "1.20.1";
    }
    if (minor === 19) {
      if (patch >= 4) return "1.19.4";
      if (patch === 3) return "1.19.3";
      return "1.19.2";
    }
    if (minor === 18) return "1.18.2";
    if (minor === 17) return "1.17.1";
    if (minor === 16) return patch >= 2 ? "1.16.5" : "1.15.2";
    if (minor === 15) return "1.15.2";
    if (minor >= 13) return "1.14.4";
    if (minor >= 11) return "1.12.2";
    if (minor >= 9) return "1.10.2";
    return "1.7.10";
  }

  return langFormat === "lang" ? "1.12.2" : "1.21.1";
}
