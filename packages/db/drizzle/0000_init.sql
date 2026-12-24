-- Initial schema for Mod-L10n (PostgreSQL 13+ & pgvector >= 0.8.7)
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Better Auth tables
CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "email_verified" boolean DEFAULT false NOT NULL,
  "image" text,
  "role" text DEFAULT 'user' NOT NULL,
  "banned" boolean DEFAULT false NOT NULL,
  "ban_reason" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "role" text DEFAULT 'user' NOT NULL;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "banned" boolean DEFAULT false NOT NULL;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "ban_reason" text;

CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "token" text NOT NULL UNIQUE,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "session_user_id_idx" ON "session" ("user_id");

CREATE TABLE IF NOT EXISTS "account" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL,
  "provider_id" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "access_token" text,
  "refresh_token" text,
  "id_token" text,
  "access_token_expires_at" timestamptz,
  "refresh_token_expires_at" timestamptz,
  "scope" text,
  "password" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "account_user_id_idx" ON "account" ("user_id");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz DEFAULT now(),
  "updated_at" timestamptz DEFAULT now()
);

-- Mods & Mod Versions
CREATE TABLE IF NOT EXISTS "mods" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "mod_id" text NOT NULL,
  "loader" text NOT NULL,
  "display_name" text NOT NULL,
  "description" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "mods_loader_mod_id_uidx" ON "mods" ("loader", "mod_id");

CREATE TABLE IF NOT EXISTS "mod_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "mod_record_id" uuid NOT NULL REFERENCES "mods"("id") ON DELETE CASCADE,
  "mod_id" text NOT NULL,
  "loader" text NOT NULL,
  "mod_version" text NOT NULL,
  "mc_version" text NOT NULL,
  "display_name" text NOT NULL,
  "source_sha256" text NOT NULL,
  "lang_format" text DEFAULT 'json' NOT NULL,
  "meta_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "mod_versions_source_sha256_uidx" ON "mod_versions" ("source_sha256");
CREATE INDEX IF NOT EXISTS "mod_versions_dedup_meta_idx" ON "mod_versions" ("loader", "mod_id", "mod_version", "mc_version");
CREATE INDEX IF NOT EXISTS "mod_versions_dedup_mod_version_idx" ON "mod_versions" ("mod_id", "mod_version", "lang_format");
CREATE INDEX IF NOT EXISTS "mod_versions_lower_mod_id_version_idx" ON "mod_versions" (lower("mod_id"), lower(btrim("mod_version")), "lang_format");
CREATE INDEX IF NOT EXISTS "mod_versions_lower_mod_id_ver_only_idx" ON "mod_versions" (lower("mod_id"), lower(btrim("mod_version")));

-- Translation Artifacts (Public Plaza)
CREATE TABLE IF NOT EXISTS "translation_artifacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "mod_version_id" uuid NOT NULL REFERENCES "mod_versions"("id") ON DELETE CASCADE,
  "created_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "target_lang" text DEFAULT 'zh_cn' NOT NULL,
  "lang_r2_key" text NOT NULL,
  "pack_r2_key" text,
  "entry_count" integer DEFAULT 0 NOT NULL,
  "glossary_version" text DEFAULT 'v1' NOT NULL,
  "quality_status" text DEFAULT 'verified' NOT NULL,
  "quality_warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "is_public" boolean DEFAULT true NOT NULL,
  "download_count" integer DEFAULT 0 NOT NULL,
  "last_downloaded_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "translation_artifacts" ADD COLUMN IF NOT EXISTS "created_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "translation_artifacts_version_lang_uidx" ON "translation_artifacts" ("mod_version_id", "target_lang");
CREATE INDEX IF NOT EXISTS "translation_artifacts_public_created_idx" ON "translation_artifacts" ("is_public", "created_at");
CREATE INDEX IF NOT EXISTS "translation_artifacts_created_by_idx" ON "translation_artifacts" ("created_by_user_id");

-- Translation Tasks & Checkpoints
CREATE TABLE IF NOT EXISTS "translation_tasks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "file_name" text NOT NULL,
  "file_size" bigint NOT NULL,
  "upload_sha256" text NOT NULL,
  "tmp_r2_key" text,
  "target_lang" text DEFAULT 'zh_cn' NOT NULL,
  "mod_version_id" uuid REFERENCES "mod_versions"("id") ON DELETE SET NULL,
  "artifact_id" uuid REFERENCES "translation_artifacts"("id") ON DELETE SET NULL,
  "status" text DEFAULT 'awaiting_upload' NOT NULL,
  "mode" text DEFAULT 'fast' NOT NULL,
  "user_prompt" text,
  "progress_done" integer DEFAULT 0 NOT NULL,
  "progress_total" integer DEFAULT 0 NOT NULL,
  "token_used" integer DEFAULT 0 NOT NULL,
  "prompt_tokens" integer DEFAULT 0 NOT NULL,
  "completion_tokens" integer DEFAULT 0 NOT NULL,
  "model_name" text,
  "error_code" text,
  "error_detail" text,
  "attempt" integer DEFAULT 0 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE "translation_tasks" ADD COLUMN IF NOT EXISTS "user_prompt" text;
CREATE INDEX IF NOT EXISTS "translation_tasks_user_created_idx" ON "translation_tasks" ("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "translation_tasks_status_updated_idx" ON "translation_tasks" ("status", "updated_at");
CREATE UNIQUE INDEX IF NOT EXISTS "translation_tasks_active_sha256_uidx"
  ON "translation_tasks" ("upload_sha256", "target_lang")
  WHERE "status" IN ('awaiting_upload', 'queued_parse', 'parsing', 'queued_translate', 'translating', 'packaging');

CREATE TABLE IF NOT EXISTS "translation_checkpoints" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "task_id" uuid NOT NULL REFERENCES "translation_tasks"("id") ON DELETE CASCADE,
  "namespace" text NOT NULL,
  "chunk_index" integer NOT NULL,
  "translated_json" jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "translation_checkpoints_task_ns_chunk_uidx" ON "translation_checkpoints" ("task_id", "namespace", "chunk_index");

-- Daily Quota Anti-Abuse Ledger (preserves usage when users delete tasks)
CREATE TABLE IF NOT EXISTS "user_daily_quota_ledger" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "usage_date" text NOT NULL,
  "deleted_completed_tasks" integer DEFAULT 0 NOT NULL,
  "deleted_translated_entries" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "usage_date")
);

-- Minecraft Standard Glossary
CREATE TABLE IF NOT EXISTS "glossary_terms" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source_text" text NOT NULL,
  "source_normalized" text NOT NULL,
  "target_text" text NOT NULL,
  "context" text,
  "domain" text DEFAULT 'vanilla' NOT NULL,
  "glossary_version" text DEFAULT 'v1' NOT NULL,
  "source_license" text DEFAULT 'CC BY-NC-SA 4.0' NOT NULL,
  "embedding" vector(1536),
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "glossary_terms_norm_domain_uidx" ON "glossary_terms" ("source_normalized", "domain");
CREATE INDEX IF NOT EXISTS "glossary_terms_source_norm_idx" ON "glossary_terms" ("source_normalized");
CREATE INDEX IF NOT EXISTS "glossary_terms_fts_idx" ON "glossary_terms" USING GIN (to_tsvector('english', "source_text"));
CREATE INDEX IF NOT EXISTS "glossary_terms_trgm_idx" ON "glossary_terms" USING GIN ("source_normalized" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "glossary_terms_embedding_hnsw_idx" ON "glossary_terms" USING hnsw ("embedding" vector_cosine_ops);
