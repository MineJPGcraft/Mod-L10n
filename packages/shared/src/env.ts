import { z } from "zod";

const booleanString = z
  .union([z.boolean(), z.string()])
  .transform((v) => {
    if (typeof v === "boolean") return v;
    return ["1", "true", "yes", "on"].includes(v.toLowerCase());
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),

  DATABASE_URL: z.string().min(1).default("postgresql://postgres:postgres@localhost:5432/mod_l10n"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(20),

  BETTER_AUTH_SECRET: z.string().min(16).default("dev-only-change-me-in-production-32-chars"),
  BETTER_AUTH_URL: z.string().url().optional(),
  CASDOOR_DISCOVERY_URL: z.string().optional().default(""),
  CASDOOR_CLIENT_ID: z.string().optional().default(""),
  CASDOOR_CLIENT_SECRET: z.string().optional().default(""),
  ALLOW_ANONYMOUS_UPLOAD: booleanString.default(false),
  ADMIN_EMAILS: z.string().optional().default(""),

  R2_ENDPOINT: z.string().default("http://localhost:9000"),
  R2_REGION: z.string().default("auto"),
  R2_BUCKET: z.string().default("mod-l10n"),
  R2_ACCESS_KEY_ID: z.string().default(""),
  R2_SECRET_ACCESS_KEY: z.string().default(""),
  R2_PUBLIC_BASE_URL: z.string().optional().default(""),
  R2_PRESIGN_UPLOAD_TTL: z.coerce.number().int().min(60).max(3600).default(900),
  R2_PRESIGN_DOWNLOAD_TTL: z.coerce.number().int().min(60).max(3600).default(600),

  LLM_API_KEY: z.string().default(""),
  LLM_BASE_URL: z.string().default("https://api.openai.com/v1"),
  LLM_MODEL: z.string().default("gpt-4.1-mini"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().min(64).max(4096).default(1536),

  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().min(1).max(500).default(100),
  USER_MAX_CONCURRENT_TASKS: z.coerce.number().int().min(1).max(20).default(3),
  USER_DAILY_TASK_LIMIT: z.coerce.number().int().min(1).max(500).default(20),
  USER_DAILY_ENTRY_LIMIT: z.coerce.number().int().min(1).max(5000000).default(10000),
  LLM_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
  LLM_RPM_LIMIT: z.coerce.number().int().min(1).max(10000).default(60),
  LLM_TPM_LIMIT: z.coerce.number().int().min(1000).max(10000000).default(120000),

  WORKER_PARSE_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
  WORKER_FAST_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  WORKER_AGENT_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  AGENT_SANDBOX_COMMAND: z.string().optional().default(""),
  AGENT_FALLBACK_TIMEOUT_MS: z.coerce.number().int().min(10000).max(1800000).default(600000),

  CLEANUP_TMP_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  CLEANUP_STALE_TASK_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
  CLEANUP_PACK_INACTIVE_DAYS: z.coerce.number().int().min(1).max(365).default(60),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  if (source === process.env && cachedEnv) {
    return cachedEnv;
  }
  const parsed = envSchema.parse(source);
  if (source === process.env) {
    cachedEnv = parsed;
  }
  return parsed;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
