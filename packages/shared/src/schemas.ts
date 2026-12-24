import { z } from "zod";
import { MOD_LOADERS, QUALITY_STATUSES, TASK_MODES, TASK_STATUSES } from "./enums";

export const sha256Schema = z
  .string()
  .regex(/^[a-f0-9]{64}$/i, "SHA-256 必须为 64 位十六进制字符串")
  .transform((v) => v.toLowerCase());

export const prepareTaskRequestSchema = z.object({
  fileName: z
    .string()
    .min(1)
    .max(255)
    .refine(
      (name) => name.toLowerCase().endsWith(".jar") || name.toLowerCase().endsWith(".zip"),
      "仅支持 .jar 或 .zip 模组文件",
    ),
  fileSize: z.number().int().positive(),
  sha256: sha256Schema,
  targetLang: z.string().default("zh_cn"),
  userNotes: z.string().max(400, "补充说明不能超过 400 字").optional(),
});
export type PrepareTaskRequest = z.infer<typeof prepareTaskRequestSchema>;

export const prepareTaskResponseSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("instant_reuse"),
    taskId: z.string(),
    artifactId: z.string(),
    downloadUrl: z.string(),
    modName: z.string(),
    modVersion: z.string(),
    mcVersion: z.string(),
    loader: z.enum(MOD_LOADERS),
  }),
  z.object({
    outcome: z.literal("joined_existing"),
    taskId: z.string(),
    status: z.enum(TASK_STATUSES),
  }),
  z.object({
    outcome: z.literal("upload_required"),
    taskId: z.string(),
    uploadUrl: z.string(),
    tmpR2Key: z.string(),
    expiresInSeconds: z.number().int().positive(),
  }),
]);
export type PrepareTaskResponse = z.infer<typeof prepareTaskResponseSchema>;

export const taskSnapshotSchema = z.object({
  id: z.string(),
  status: z.enum(TASK_STATUSES),
  mode: z.enum(TASK_MODES),
  fileName: z.string(),
  uploadSha256: z.string(),
  progressDone: z.number().int().nonnegative(),
  progressTotal: z.number().int().nonnegative(),
  tokenUsed: z.number().int().nonnegative(),
  promptTokens: z.number().int().nonnegative().optional(),
  completionTokens: z.number().int().nonnegative().optional(),
  modelName: z.string().nullable().optional(),
  errorCode: z.string().nullable(),
  errorDetail: z.string().nullable(),
  userNotes: z.string().nullable().optional(),
  attempt: z.number().int().nonnegative(),
  artifactId: z.string().nullable(),
  modInfo: z
    .object({
      modId: z.string(),
      displayName: z.string(),
      loader: z.enum(MOD_LOADERS),
      modVersion: z.string(),
      mcVersion: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TaskSnapshot = z.infer<typeof taskSnapshotSchema>;

export const plazaQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  loader: z.enum(["all", ...MOD_LOADERS]).optional().default("all"),
  mcVersion: z.string().trim().max(32).optional().default(""),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(18),
});
export type PlazaQuery = z.infer<typeof plazaQuerySchema>;

export const plazaItemSchema = z.object({
  artifactId: z.string(),
  modId: z.string(),
  displayName: z.string(),
  description: z.string().nullable(),
  loader: z.enum(MOD_LOADERS),
  modVersion: z.string(),
  mcVersion: z.string(),
  targetLang: z.string(),
  entryCount: z.number().int().nonnegative(),
  qualityStatus: z.enum(QUALITY_STATUSES),
  downloadCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type PlazaItem = z.infer<typeof plazaItemSchema>;

export const plazaModGroupSchema = z.object({
  groupKey: z.string(),
  displayName: z.string(),
  modIds: z.array(z.string()),
  description: z.string().nullable(),
  loaders: z.array(z.enum(MOD_LOADERS)),
  mcVersions: z.array(z.string()),
  versionCount: z.number().int().positive(),
  latestModVersion: z.string(),
  latestArtifactId: z.string(),
  maxEntryCount: z.number().int().nonnegative(),
  totalDownloads: z.number().int().nonnegative(),
  latestCreatedAt: z.string(),
});
export type PlazaModGroup = z.infer<typeof plazaModGroupSchema>;

export const modVersionArtifactSchema = z.object({
  artifactId: z.string(),
  modId: z.string(),
  displayName: z.string(),
  loader: z.enum(MOD_LOADERS),
  modVersion: z.string(),
  mcVersion: z.string(),
  mcVersionRaw: z.string().nullable(),
  langFormat: z.enum(["json", "lang"]),
  targetLang: z.string(),
  entryCount: z.number().int().nonnegative(),
  qualityStatus: z.enum(QUALITY_STATUSES),
  qualityWarnings: z.array(z.string()),
  isBuiltinExtracted: z.boolean(),
  downloadCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type ModVersionArtifact = z.infer<typeof modVersionArtifactSchema>;

/** Time window (in minutes) during which the original contributor may withdraw an un-reused artifact */
export const ARTIFACT_WITHDRAW_WINDOW_MINUTES = 30;

export const parseJobPayloadSchema = z.object({
  taskId: z.string().uuid(),
});
export type ParseJobPayload = z.infer<typeof parseJobPayloadSchema>;

export const translateJobPayloadSchema = z.object({
  taskId: z.string().uuid(),
  modVersionId: z.string().uuid().optional(),
  /** When set, re-translates from this artifact's stored R2 sourceNamespaces and updates it in place */
  retranslateArtifactId: z.string().uuid().optional(),
});
export type TranslateJobPayload = z.infer<typeof translateJobPayloadSchema>;

export const mergeArtifactsRequestSchema = z.object({
  artifactIds: z
    .array(z.string().uuid("成品 ID 格式不正确"))
    .min(2, "至少需要选择 2 个模组汉化包才能合并")
    .max(50, "单次最多合并 50 个模组汉化包"),
  packName: z.string().trim().max(60, "资源包名称最多 60 字").optional(),
  targetMcVersion: z.string().trim().max(32).optional(),
});
export type MergeArtifactsRequest = z.infer<typeof mergeArtifactsRequestSchema>;
