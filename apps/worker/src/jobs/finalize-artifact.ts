import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { buildResourcePackZip, type LangFormat } from "@mod-l10n/core";
import {
  getDb,
  translationArtifacts,
  translationCheckpoints,
  translationTasks,
} from "@mod-l10n/db";
import {
  buildArtifactLangKey,
  buildArtifactPackKey,
  getR2Storage,
} from "@mod-l10n/storage";
import { TaskCancelledError, type FastTranslationResult } from "@mod-l10n/translator";

export interface StoredLangBundle {
  version: 1;
  modId: string;
  modName: string;
  modVersion: string;
  mcVersion: string;
  mcVersionRaw?: string | null;
  targetLang: string;
  langFormat: LangFormat;
  sourceNamespaces: Record<string, Record<string, string>>;
  namespaces: Record<string, Record<string, string>>;
}

/**
 * Packages translated namespaces into a Minecraft resource pack .zip,
 * uploads both the long-lived langs/ JSON bundle and the packs/ .zip to R2,
 * inserts/updates translation_artifacts (preserving first contributor attribution),
 * marks the task completed, and cleans tmp/.
 */
export async function finalizeTranslationArtifact(params: {
  taskId: string;
  modVersionId: string;
  modId: string;
  modName: string;
  modVersion: string;
  mcVersion: string;
  mcVersionRaw?: string | null;
  targetLang: string;
  langFormat: LangFormat;
  iconBytes: Uint8Array | null;
  tmpR2Key: string | null;
  /** First contributor user ID; preserved immutably on updates/retranslations */
  createdByUserId?: string | null;
  /** When set (admin retranslation), overwrites this existing artifact's R2 bundle & row in place */
  targetArtifactId?: string | null;
  /** Optional existing langR2Key to overwrite in place so deduplicated replicas automatically benefit */
  existingLangR2Key?: string | null;
  abortSignal?: AbortSignal;
  result: FastTranslationResult;
}): Promise<string> {
  const db = getDb();
  const storage = getR2Storage();

  if (params.abortSignal?.aborted) {
    throw new TaskCancelledError();
  }

  const packagingRows = await db
    .update(translationTasks)
    .set({
      status: "packaging",
      updatedAt: new Date(),
    })
    .where(and(eq(translationTasks.id, params.taskId), ne(translationTasks.status, "cancelled")))
    .returning({ id: translationTasks.id });

  if (packagingRows.length === 0) {
    throw new TaskCancelledError();
  }

  const isInPlaceUpdate = Boolean(params.targetArtifactId);
  const artifactId = params.targetArtifactId ?? randomUUID();
  const langR2Key =
    params.existingLangR2Key ?? buildArtifactLangKey(artifactId, params.targetLang);
  const packR2Key = buildArtifactPackKey(artifactId);

  const bundle: StoredLangBundle = {
    version: 1,
    modId: params.modId,
    modName: params.modName,
    modVersion: params.modVersion,
    mcVersion: params.mcVersion,
    mcVersionRaw: params.mcVersionRaw ?? null,
    targetLang: params.targetLang,
    langFormat: params.langFormat,
    sourceNamespaces: params.result.sourceNamespaces,
    namespaces: params.result.namespaces,
  };

  const { zipBytes } = buildResourcePackZip({
    modName: params.modName,
    modVersion: params.modVersion,
    mcVersion: params.mcVersion,
    mcVersionRaw: params.mcVersionRaw ?? null,
    targetLang: params.targetLang,
    namespaces: params.result.namespaces,
    langFormat: params.langFormat,
    iconBytes: params.iconBytes,
  });

  if (params.abortSignal?.aborted) {
    throw new TaskCancelledError();
  }

  // Upload durable lang JSON and downloadable .zip pack to R2
  await Promise.all([
    storage.putObject({
      key: langR2Key,
      body: JSON.stringify(bundle),
      contentType: "application/json; charset=utf-8",
    }),
    storage.putObject({
      key: packR2Key,
      body: zipBytes,
      contentType: "application/zip",
    }),
  ]);

  let resolvedArtifactId = artifactId;

  if (isInPlaceUpdate) {
    await db
      .update(translationArtifacts)
      .set({
        langR2Key,
        packR2Key,
        entryCount: params.result.totalEntries,
        glossaryVersion: "v2",
        qualityStatus: params.result.qualityStatus,
        qualityWarnings: params.result.qualityWarnings,
        updatedAt: new Date(),
      })
      .where(eq(translationArtifacts.id, artifactId));

    // Also refresh metadata & invalidate stale ZIP cache on any replica artifacts sharing the same langR2Key
    await db
      .update(translationArtifacts)
      .set({
        packR2Key: null,
        entryCount: params.result.totalEntries,
        glossaryVersion: "v2",
        qualityStatus: params.result.qualityStatus,
        qualityWarnings: params.result.qualityWarnings,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(translationArtifacts.langR2Key, langR2Key),
          ne(translationArtifacts.id, artifactId),
        ),
      );
  } else {
    const contributorId = params.createdByUserId ?? null;
    const [artifact] = await db
      .insert(translationArtifacts)
      .values({
        id: artifactId,
        modVersionId: params.modVersionId,
        createdByUserId: contributorId,
        targetLang: params.targetLang,
        langR2Key,
        packR2Key,
        entryCount: params.result.totalEntries,
        glossaryVersion: "v2",
        qualityStatus: params.result.qualityStatus,
        qualityWarnings: params.result.qualityWarnings,
        isPublic: true,
      })
      .onConflictDoUpdate({
        target: [translationArtifacts.modVersionId, translationArtifacts.targetLang],
        set: {
          createdByUserId: sql`COALESCE(${translationArtifacts.createdByUserId}, ${contributorId})`,
          langR2Key,
          packR2Key,
          entryCount: params.result.totalEntries,
          glossaryVersion: "v2",
          qualityStatus: params.result.qualityStatus,
          qualityWarnings: params.result.qualityWarnings,
          updatedAt: new Date(),
        },
      })
      .returning({ id: translationArtifacts.id });

    resolvedArtifactId = artifact?.id ?? artifactId;
  }

  await db
    .update(translationTasks)
    .set({
      status: "completed",
      artifactId: resolvedArtifactId,
      progressDone: params.result.totalEntries,
      progressTotal: params.result.totalEntries,
      tokenUsed: params.result.usage.totalTokens,
      promptTokens: params.result.usage.promptTokens,
      completionTokens: params.result.usage.completionTokens,
      modelName: params.result.modelName,
      errorCode: null,
      errorDetail: null,
      updatedAt: new Date(),
    })
    .where(and(eq(translationTasks.id, params.taskId), ne(translationTasks.status, "cancelled")));

  // Best-effort cleanup of checkpoints and temporary uploaded .jar
  await db
    .delete(translationCheckpoints)
    .where(eq(translationCheckpoints.taskId, params.taskId))
    .catch(() => {});
  if (params.tmpR2Key) {
    await storage.deleteObject(params.tmpR2Key).catch(() => {});
  }

  return resolvedArtifactId;
}
