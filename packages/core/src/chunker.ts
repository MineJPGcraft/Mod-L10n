import { shouldSkipTranslation } from "./placeholders";

export interface TranslationChunk {
  index: number;
  groupPrefix: string;
  entries: Record<string, string>;
  entryCount: number;
  charCount: number;
}

export interface ChunkingOptions {
  maxEntriesPerChunk: number;
  maxCharsPerChunk: number;
}

export const DEFAULT_CHUNKING_OPTIONS: ChunkingOptions = {
  maxEntriesPerChunk: 60,
  maxCharsPerChunk: 2800,
};

function getKeyPrefixGroup(key: string): string {
  const parts = key.split(".");
  if (parts.length >= 2) {
    return `${parts[0]}.${parts[1]}`;
  }
  return parts[0] ?? "misc";
}

/**
 * Splits language entries into skipped (verbatim) entries and prefix-grouped chunks
 * bounded by both entry count and character count to improve translation consistency.
 */
export function buildTranslationChunks(
  entries: Record<string, string>,
  options: Partial<ChunkingOptions> = {},
): {
  skippedEntries: Record<string, string>;
  chunks: TranslationChunk[];
} {
  const opts: ChunkingOptions = { ...DEFAULT_CHUNKING_OPTIONS, ...options };
  const skippedEntries: Record<string, string> = {};
  const grouped = new Map<string, Array<[string, string]>>();

  for (const [key, value] of Object.entries(entries)) {
    if (shouldSkipTranslation(value)) {
      skippedEntries[key] = value;
      continue;
    }
    const prefix = getKeyPrefixGroup(key);
    const list = grouped.get(prefix) ?? [];
    list.push([key, value]);
    grouped.set(prefix, list);
  }

  // Sort prefix groups deterministically so checkpoints & retries are reproducible
  const sortedPrefixes = [...grouped.keys()].sort();
  const chunks: TranslationChunk[] = [];

  let currentEntries: Record<string, string> = {};
  let currentCount = 0;
  let currentChars = 0;
  let currentGroup = sortedPrefixes[0] ?? "default";

  const flush = () => {
    if (currentCount === 0) return;
    chunks.push({
      index: chunks.length,
      groupPrefix: currentGroup,
      entries: currentEntries,
      entryCount: currentCount,
      charCount: currentChars,
    });
    currentEntries = {};
    currentCount = 0;
    currentChars = 0;
  };

  for (const prefix of sortedPrefixes) {
    const list = grouped.get(prefix)!;
    // Start a fresh chunk if switching prefix group and current chunk is already >= 60% full
    if (
      currentCount > 0 &&
      (currentCount >= Math.floor(opts.maxEntriesPerChunk * 0.6) ||
        currentChars >= Math.floor(opts.maxCharsPerChunk * 0.6))
    ) {
      flush();
      currentGroup = prefix;
    }
    if (currentCount === 0) {
      currentGroup = prefix;
    }

    for (const [key, value] of list) {
      const entrySize = key.length + value.length + 8;
      if (
        currentCount > 0 &&
        (currentCount + 1 > opts.maxEntriesPerChunk ||
          currentChars + entrySize > opts.maxCharsPerChunk)
      ) {
        flush();
        currentGroup = prefix;
      }
      currentEntries[key] = value;
      currentCount += 1;
      currentChars += entrySize;
    }
  }

  flush();

  return { skippedEntries, chunks };
}
