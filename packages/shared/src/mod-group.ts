import { MOD_LOADERS, type ModLoader } from "./enums";

/**
 * Normalizes a mod's display name into a canonical grouping key.
 * Must stay equivalent to the SQL expression:
 *   lower(btrim(regexp_replace(display_name, '\s+', ' ', 'g')))
 */
export function normalizeModGroupKey(displayName: string): string {
  return displayName.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Normalizes a mod version string for version-level deduplication and grouping.
 */
export function normalizeModVersionKey(modVersion: string): string {
  return modVersion.trim().toLowerCase();
}

/**
 * Encodes a canonical mod group key into a safe `/mods/...` URL path.
 * Segments split on `/` are encoded individually so names containing `/`
 * remain routable through Next.js catch-all `[...slug]` even behind proxies
 * that normalize `%2F`.
 */
export function buildModGroupHref(
  groupKeyOrDisplayName: string,
  filters?: { loader?: string | null; mcVersion?: string | null },
): string {
  const key = normalizeModGroupKey(groupKeyOrDisplayName);
  const encodedPath = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  const params = new URLSearchParams();
  if (filters?.loader && filters.loader !== "all") {
    params.set("loader", filters.loader);
  }
  if (filters?.mcVersion && filters.mcVersion.trim()) {
    params.set("mcVersion", filters.mcVersion.trim());
  }

  const qs = params.toString();
  return `/mods/${encodedPath}${qs ? `?${qs}` : ""}`;
}

/**
 * Decodes Next.js `[...slug]` params back into a canonical mod group key.
 */
export function decodeModGroupSlug(segments: string[]): string {
  const decoded = segments
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");

  return normalizeModGroupKey(decoded);
}

function parseMcVersionTuple(
  mcVersion: string,
): { major: number; minor: number; patch: number } | null {
  const m = mcVersion.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: m[3] ? Number(m[3]) : 0,
  };
}

/**
 * Sorts Minecraft versions in descending order (newest first), keeping
 * `"unknown"` or unparseable versions at the end.
 */
export function compareMcVersionsDesc(a: string, b: string): number {
  const aUnknown = !a || a.toLowerCase() === "unknown";
  const bUnknown = !b || b.toLowerCase() === "unknown";
  if (aUnknown && bUnknown) return 0;
  if (aUnknown) return 1;
  if (bUnknown) return -1;

  const pa = parseMcVersionTuple(a);
  const pb = parseMcVersionTuple(b);
  if (!pa && !pb) return b.localeCompare(a);
  if (!pa) return 1;
  if (!pb) return -1;

  if (pb.major !== pa.major) return pb.major - pa.major;
  if (pb.minor !== pa.minor) return pb.minor - pa.minor;
  if (pb.patch !== pa.patch) return pb.patch - pa.patch;
  return b.localeCompare(a);
}

const LOADER_ORDER: Record<ModLoader, number> = Object.fromEntries(
  MOD_LOADERS.map((loader, idx) => [loader, idx]),
) as Record<ModLoader, number>;

export function sortLoaders(loaders: Iterable<ModLoader>): ModLoader[] {
  return [...new Set(loaders)].sort(
    (a, b) => (LOADER_ORDER[a] ?? 99) - (LOADER_ORDER[b] ?? 99),
  );
}
