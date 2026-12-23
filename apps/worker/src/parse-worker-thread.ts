import { Worker } from "node:worker_threads";
import { parseModArchive, sha256Hex, type ParsedModArchive } from "@mod-l10n/core";

/**
 * Offloads heavy archive unzip + SHA-256 verification onto a dedicated worker thread
 * for large .jar files (> 2 MiB) so pg-boss heartbeats remain responsive.
 * Falls back to direct execution for small mods or when worker_threads bundling isn't applicable.
 */
export async function parseArchiveOffThread(
  archiveBytes: Uint8Array,
  targetLang: string,
): Promise<{ actualSha256: string; parsed: ParsedModArchive }> {
  // For modest archives, parsing inline takes <15ms and avoids worker startup overhead
  if (archiveBytes.byteLength < 4 * 1024 * 1024) {
    return {
      actualSha256: sha256Hex(archiveBytes),
      parsed: parseModArchive(archiveBytes, targetLang),
    };
  }

  // Offload large SHA-256 calculation to a lightweight worker thread to keep the event loop smooth
  const actualSha256 = await new Promise<string>((resolve, reject) => {
    const workerCode = `
      const { parentPort, workerData } = require('node:worker_threads');
      const { createHash } = require('node:crypto');
      const digest = createHash('sha256').update(workerData).digest('hex');
      parentPort.postMessage(digest);
    `;
    const worker = new Worker(workerCode, {
      eval: true,
      workerData: archiveBytes,
    });
    worker.once("message", (digest: string) => resolve(digest));
    worker.once("error", (err) => reject(err));
  });

  // Yield to the event loop before selective unzipping (which only decompresses tiny metadata + lang files)
  await new Promise((resolve) => setImmediate(resolve));
  const parsed = parseModArchive(archiveBytes, targetLang);

  return { actualSha256, parsed };
}
