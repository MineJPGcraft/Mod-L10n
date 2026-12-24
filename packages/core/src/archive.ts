import { unzipSync, type UnzipFileInfo } from "fflate";
import { ERROR_CODES, type ErrorCode } from "@mod-l10n/shared";

export class ArchiveSecurityError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "ArchiveSecurityError";
    this.code = code;
  }
}

export interface SafeUnzipLimits {
  maxEntries: number;
  maxSingleFileBytes: number;
  maxTotalUncompressedBytes: number;
  maxCompressionRatio: number;
  minRatioCheckBytes: number;
}

export const DEFAULT_UNZIP_LIMITS: SafeUnzipLimits = {
  maxEntries: 20_000,
  maxSingleFileBytes: 32 * 1024 * 1024, // 32 MiB
  maxTotalUncompressedBytes: 256 * 1024 * 1024, // 256 MiB
  maxCompressionRatio: 100,
  minRatioCheckBytes: 1 * 1024 * 1024, // Only enforce compression ratio above 1 MiB
};

export interface JarManifestInspection {
  entryNames: string[];
  nestedJars: string[];
  nonStandardLocalizationPaths: string[];
  totalEntries: number;
  totalReportedBytes: number;
}

/**
 * Validates that an archive entry path does not attempt directory traversal,
 * absolute path injection, Windows drive prefixes, or null-byte tricks.
 */
export function assertSafeEntryPath(entryName: string): void {
  if (!entryName || entryName.includes("\0")) {
    throw new ArchiveSecurityError(
      ERROR_CODES.PATH_TRAVERSAL,
      `非法压缩包路径（包含空字符或为空）: ${entryName}`,
    );
  }
  const normalized = entryName.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new ArchiveSecurityError(
      ERROR_CODES.PATH_TRAVERSAL,
      `压缩包包含绝对路径条目: ${entryName}`,
    );
  }
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "..")) {
    throw new ArchiveSecurityError(
      ERROR_CODES.PATH_TRAVERSAL,
      `压缩包包含路径穿越条目: ${entryName}`,
    );
  }
}

function validateFileHeader(
  file: UnzipFileInfo,
  state: { entryCount: number; reportedTotalBytes: number },
  limits: SafeUnzipLimits,
): void {
  assertSafeEntryPath(file.name);

  state.entryCount += 1;
  if (state.entryCount > limits.maxEntries) {
    throw new ArchiveSecurityError(
      ERROR_CODES.ZIP_BOMB_DETECTED,
      `压缩包条目数超出上限 (${limits.maxEntries})`,
    );
  }

  if (file.originalSize > limits.maxSingleFileBytes) {
    throw new ArchiveSecurityError(
      ERROR_CODES.ZIP_BOMB_DETECTED,
      `单个文件解压体积过大 (${file.name}: ${file.originalSize} bytes)`,
    );
  }

  state.reportedTotalBytes += file.originalSize;
  if (state.reportedTotalBytes > limits.maxTotalUncompressedBytes) {
    throw new ArchiveSecurityError(
      ERROR_CODES.ZIP_BOMB_DETECTED,
      `压缩包总解压体积超出上限 (${limits.maxTotalUncompressedBytes} bytes)`,
    );
  }

  if (file.originalSize >= limits.minRatioCheckBytes) {
    const compressed = Math.max(file.size, 1);
    const ratio = file.originalSize / compressed;
    if (ratio > limits.maxCompressionRatio) {
      throw new ArchiveSecurityError(
        ERROR_CODES.ZIP_BOMB_DETECTED,
        `检测到异常高压缩膨胀比 (${file.name}: ${ratio.toFixed(1)}x)`,
      );
    }
  }
}

/**
 * Safely unpacks selected entries from a .jar / .zip buffer while inspecting
 * EVERY entry header for zip-bomb / path-traversal attacks.
 */
export function safeSelectiveUnzip(
  archiveBytes: Uint8Array,
  predicate: (entryName: string) => boolean,
  limits: Partial<SafeUnzipLimits> = {},
): {
  files: Record<string, Uint8Array>;
  manifest: JarManifestInspection;
} {
  const effectiveLimits: SafeUnzipLimits = { ...DEFAULT_UNZIP_LIMITS, ...limits };
  const state = { entryCount: 0, reportedTotalBytes: 0 };
  const entryNames: string[] = [];
  const nestedJars: string[] = [];
  const nonStandardLocalizationPaths: string[] = [];

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(archiveBytes, {
      filter(file) {
        validateFileHeader(file, state, effectiveLimits);
        const normalized = file.name.replace(/\\/g, "/");
        entryNames.push(normalized);

        if (/^META-INF\/(?:jars|jarjar)\/.+\.jar$/i.test(normalized)) {
          nestedJars.push(normalized);
        } else if (
          /(?:patchouli_books|guidebook|book|kubejs|ftbquests)\/.+\.(?:json|snbt|txt|md)$/i.test(
            normalized,
          )
        ) {
          nonStandardLocalizationPaths.push(normalized);
        }

        if (normalized.endsWith("/")) {
          return false;
        }
        return predicate(normalized);
      },
    });
  } catch (err) {
    if (err instanceof ArchiveSecurityError) {
      throw err;
    }
    throw new ArchiveSecurityError(
      ERROR_CODES.INVALID_ARCHIVE,
      `无法解析 ZIP/JAR 压缩包: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Secondary guard: verify actual decompressed byte lengths (guards against spoofed ZIP headers)
  let actualTotalBytes = 0;
  for (const [name, content] of Object.entries(files)) {
    if (content.byteLength > effectiveLimits.maxSingleFileBytes) {
      throw new ArchiveSecurityError(
        ERROR_CODES.ZIP_BOMB_DETECTED,
        `单文件实际解压体积超出上限 (${name}: ${content.byteLength} bytes)`,
      );
    }
    actualTotalBytes += content.byteLength;
    if (actualTotalBytes > effectiveLimits.maxTotalUncompressedBytes) {
      throw new ArchiveSecurityError(
        ERROR_CODES.ZIP_BOMB_DETECTED,
        `实际总解压体积超出上限 (${actualTotalBytes} bytes)`,
      );
    }
  }

  return {
    files,
    manifest: {
      entryNames,
      nestedJars,
      nonStandardLocalizationPaths,
      totalEntries: state.entryCount,
      totalReportedBytes: state.reportedTotalBytes,
    },
  };
}
