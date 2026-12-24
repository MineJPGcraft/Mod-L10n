import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

// ============================================================
// Better Auth Core Tables (Casdoor OIDC / MCJPG Passport)
// ============================================================

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role").notNull().default("user"), // user | admin
  banned: boolean("banned").notNull().default(false),
  banReason: text("ban_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// ============================================================
// Mod Metadata & Two-Layer Deduplication Tables
// ============================================================

export const mods = pgTable(
  "mods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    modId: text("mod_id").notNull(),
    loader: text("loader").notNull(), // fabric | neoforge | forge | quilt | unknown
    displayName: text("display_name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("mods_loader_mod_id_uidx").on(table.loader, table.modId)],
);

export const modVersions = pgTable(
  "mod_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    modRecordId: uuid("mod_record_id")
      .notNull()
      .references(() => mods.id, { onDelete: "cascade" }),
    modId: text("mod_id").notNull(),
    loader: text("loader").notNull(),
    modVersion: text("mod_version").notNull(),
    mcVersion: text("mc_version").notNull(),
    displayName: text("display_name").notNull(),
    sourceSha256: text("source_sha256").notNull(),
    langFormat: text("lang_format").notNull().default("json"), // json | lang
    metaJson: jsonb("meta_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("mod_versions_source_sha256_uidx").on(table.sourceSha256),
    index("mod_versions_dedup_meta_idx").on(
      table.loader,
      table.modId,
      table.modVersion,
      table.mcVersion,
    ),
    index("mod_versions_dedup_mod_version_idx").on(
      table.modId,
      table.modVersion,
      table.langFormat,
    ),
  ],
);

// ============================================================
// Translation Artifacts (Public Plaza & Reusable Lang Files)
// ============================================================

export const translationArtifacts = pgTable(
  "translation_artifacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    modVersionId: uuid("mod_version_id")
      .notNull()
      .references(() => modVersions.id, { onDelete: "cascade" }),
    /** First contributor who originally generated this public artifact (used for admin provenance & withdraw window) */
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    targetLang: text("target_lang").notNull().default("zh_cn"),
    /** Persisted permanently in R2 langs/<artifactId>/<targetLang>.json */
    langR2Key: text("lang_r2_key").notNull(),
    /** Cached resource pack in R2 packs/<artifactId>.zip; nullable if expired & awaiting rebuild */
    packR2Key: text("pack_r2_key"),
    entryCount: integer("entry_count").notNull().default(0),
    glossaryVersion: text("glossary_version").notNull().default("v1"),
    qualityStatus: text("quality_status").notNull().default("verified"), // verified | warnings | fallback_partial
    qualityWarnings: jsonb("quality_warnings").$type<string[]>().notNull().default([]),
    isPublic: boolean("is_public").notNull().default(true),
    downloadCount: integer("download_count").notNull().default(0),
    lastDownloadedAt: timestamp("last_downloaded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("translation_artifacts_version_lang_uidx").on(
      table.modVersionId,
      table.targetLang,
    ),
    index("translation_artifacts_public_created_idx").on(table.isPublic, table.createdAt),
    index("translation_artifacts_created_by_idx").on(table.createdByUserId),
  ],
);

// ============================================================
// Translation Tasks & Stage Checkpoints
// ============================================================

export const translationTasks = pgTable(
  "translation_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    fileName: text("file_name").notNull(),
    fileSize: bigint("file_size", { mode: "number" }).notNull(),
    uploadSha256: text("upload_sha256").notNull(),
    tmpR2Key: text("tmp_r2_key"),
    targetLang: text("target_lang").notNull().default("zh_cn"),
    modVersionId: uuid("mod_version_id").references(() => modVersions.id, {
      onDelete: "set null",
    }),
    artifactId: uuid("artifact_id").references(() => translationArtifacts.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("awaiting_upload"),
    mode: text("mode").notNull().default("fast"), // fast | agent_fallback
    userPrompt: text("user_prompt"),
    progressDone: integer("progress_done").notNull().default(0),
    progressTotal: integer("progress_total").notNull().default(0),
    tokenUsed: integer("token_used").notNull().default(0),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    modelName: text("model_name"),
    errorCode: text("error_code"),
    errorDetail: text("error_detail"),
    attempt: integer("attempt").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("translation_tasks_user_created_idx").on(table.userId, table.createdAt),
    index("translation_tasks_status_updated_idx").on(table.status, table.updatedAt),
    // Concurrency deduplication: prevent duplicate in-flight tasks for the same file SHA-256 + lang
    uniqueIndex("translation_tasks_active_sha256_uidx")
      .on(table.uploadSha256, table.targetLang)
      .where(
        sql`${table.status} IN ('awaiting_upload', 'queued_parse', 'parsing', 'queued_translate', 'translating', 'packaging')`,
      ),
  ],
);

export const translationCheckpoints = pgTable(
  "translation_checkpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => translationTasks.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    translatedJson: jsonb("translated_json").$type<Record<string, string>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("translation_checkpoints_task_ns_chunk_uidx").on(
      table.taskId,
      table.namespace,
      table.chunkIndex,
    ),
  ],
);

export const userDailyQuotaLedger = pgTable(
  "user_daily_quota_ledger",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Calendar date string YYYY-MM-DD in UTC+8 (Asia/Shanghai) */
    usageDate: text("usage_date").notNull(),
    deletedCompletedTasks: integer("deleted_completed_tasks").notNull().default(0),
    deletedTranslatedEntries: integer("deleted_translated_entries").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.usageDate] })],
);

// ============================================================
// Minecraft Standard Glossary (Hybrid Full-Text + pgvector)
// ============================================================

export const glossaryTerms = pgTable(
  "glossary_terms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceText: text("source_text").notNull(),
    sourceNormalized: text("source_normalized").notNull(),
    targetText: text("target_text").notNull(),
    context: text("context"),
    domain: text("domain").notNull().default("vanilla"), // vanilla | mod_common | ui | advancement | enchantment | biome
    glossaryVersion: text("glossary_version").notNull().default("v1"),
    sourceLicense: text("source_license").notNull().default("CC BY-NC-SA 4.0"),
    embedding: vector("embedding", { dimensions: 1536 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("glossary_terms_norm_domain_uidx").on(table.sourceNormalized, table.domain),
    index("glossary_terms_source_norm_idx").on(table.sourceNormalized),
  ],
);
