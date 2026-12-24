export const MOD_LOADERS = ["fabric", "neoforge", "forge", "quilt", "unknown"] as const;
export type ModLoader = (typeof MOD_LOADERS)[number];

export const TASK_STATUSES = [
  "awaiting_upload",
  "queued_parse",
  "parsing",
  "queued_translate",
  "translating",
  "packaging",
  "completed",
  "reused_artifact",
  "cancelled",
  "failed",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const ACTIVE_TASK_STATUSES: readonly TaskStatus[] = [
  "awaiting_upload",
  "queued_parse",
  "parsing",
  "queued_translate",
  "translating",
  "packaging",
];

export const TERMINAL_TASK_STATUSES: readonly TaskStatus[] = [
  "completed",
  "reused_artifact",
  "cancelled",
  "failed",
];

export const TASK_MODES = ["fast", "agent_fallback", "builtin_extract"] as const;
export type TaskMode = (typeof TASK_MODES)[number];

export const QUALITY_STATUSES = ["verified", "warnings", "fallback_partial"] as const;
export type QualityStatus = (typeof QUALITY_STATUSES)[number];

export const GLOSSARY_DOMAINS = [
  "vanilla",
  "mod_common",
  "ui",
  "advancement",
  "enchantment",
  "biome",
] as const;
export type GlossaryDomain = (typeof GLOSSARY_DOMAINS)[number];

export const QUEUE_NAMES = {
  MOD_PARSE: "mod.parse",
  MOD_TRANSLATE_FAST: "mod.translate.fast",
  MOD_TRANSLATE_AGENT: "mod.translate.agent",
  SYSTEM_CLEANUP: "system.cleanup",
} as const;
export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const ERROR_CODES = {
  INVALID_ARCHIVE: "INVALID_ARCHIVE",
  NOT_A_MOD_ARCHIVE: "NOT_A_MOD_ARCHIVE",
  ZIP_BOMB_DETECTED: "ZIP_BOMB_DETECTED",
  PATH_TRAVERSAL: "PATH_TRAVERSAL",
  FILE_TOO_LARGE: "FILE_TOO_LARGE",
  NO_LANG_FILES: "NO_LANG_FILES",
  METADATA_UNPARSEABLE: "METADATA_UNPARSEABLE",
  QUOTA_EXCEEDED: "QUOTA_EXCEEDED",
  ENTRY_QUOTA_EXCEEDED: "ENTRY_QUOTA_EXCEEDED",
  CONCURRENT_LIMIT_EXCEEDED: "CONCURRENT_LIMIT_EXCEEDED",
  LLM_ERROR: "LLM_ERROR",
  VALIDATION_FAILED: "VALIDATION_FAILED",
  AGENT_TIMEOUT: "AGENT_TIMEOUT",
  UPLOAD_MISSING: "UPLOAD_MISSING",
  TASK_CANCELLED: "TASK_CANCELLED",
  INVALID_USER_NOTES: "INVALID_USER_NOTES",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  USER_BANNED: "USER_BANNED",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;
export type ErrorCode = (typeof ERROR_CODES)[number extends never ? never : keyof typeof ERROR_CODES];

/** Non-retryable error codes that should immediately fail the job without requeuing */
export const NON_RETRYABLE_ERROR_CODES: ReadonlySet<ErrorCode> = new Set([
  ERROR_CODES.INVALID_ARCHIVE,
  ERROR_CODES.NOT_A_MOD_ARCHIVE,
  ERROR_CODES.ZIP_BOMB_DETECTED,
  ERROR_CODES.PATH_TRAVERSAL,
  ERROR_CODES.FILE_TOO_LARGE,
  ERROR_CODES.NO_LANG_FILES,
  ERROR_CODES.QUOTA_EXCEEDED,
  ERROR_CODES.ENTRY_QUOTA_EXCEEDED,
  ERROR_CODES.UPLOAD_MISSING,
  ERROR_CODES.TASK_CANCELLED,
]);

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  awaiting_upload: "等待上传",
  queued_parse: "排队中",
  parsing: "解析模组中",
  queued_translate: "等待翻译",
  translating: "正在翻译",
  packaging: "正在打包",
  completed: "已完成",
  reused_artifact: "已有成品",
  cancelled: "已取消",
  failed: "处理失败",
};

export const LOADER_LABELS: Record<ModLoader, string> = {
  fabric: "Fabric",
  neoforge: "NeoForge",
  forge: "Forge",
  quilt: "Quilt",
  unknown: "通用",
};
