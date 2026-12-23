import { PgBoss } from "pg-boss";
import { closeDb } from "@mod-l10n/db";
import { getEnv, QUEUE_NAMES } from "@mod-l10n/shared";
import { LlmRateLimiter } from "@mod-l10n/translator";
import { logger } from "./logger";
import { runParseJob } from "./jobs/parse";
import { runFastTranslateJob } from "./jobs/translate-fast";
import { runAgentFallbackJob } from "./jobs/translate-agent";
import { runCleanupJob } from "./jobs/cleanup";

async function main() {
  const env = getEnv();

  const boss = new PgBoss({
    connectionString: env.DATABASE_URL,
  });

  boss.on("error", (err) => {
    logger.error({ err }, "[pg-boss] background error");
  });

  await boss.start();
  logger.info("[worker] pg-boss started");

  // Ensure all 4 isolated queues exist
  for (const queueName of Object.values(QUEUE_NAMES)) {
    await boss.createQueue(queueName);
  }

  // Shared in-process LLM rate limiter across concurrent fast-translation workers
  const llmRateLimiter = new LlmRateLimiter({
    maxConcurrency: env.LLM_MAX_CONCURRENCY,
    rpmLimit: env.LLM_RPM_LIMIT,
    tpmLimit: env.LLM_TPM_LIMIT,
  });

  // 1. mod.parse (medium-high concurrency)
  await boss.work(
    QUEUE_NAMES.MOD_PARSE,
    { localConcurrency: env.WORKER_PARSE_CONCURRENCY, batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        await runParseJob(boss, job.data, job.id);
      }
    },
  );

  // 2. mod.translate.fast (medium-low concurrency gated by LLM rate limiter)
  await boss.work(
    QUEUE_NAMES.MOD_TRANSLATE_FAST,
    { localConcurrency: env.WORKER_FAST_CONCURRENCY, batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        await runFastTranslateJob(job.data, llmRateLimiter, job.id);
      }
    },
  );

  // 3. mod.translate.agent (strictly low concurrency: 1~2)
  await boss.work(
    QUEUE_NAMES.MOD_TRANSLATE_AGENT,
    { localConcurrency: env.WORKER_AGENT_CONCURRENCY, batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        await runAgentFallbackJob(job.data, job.id);
      }
    },
  );

  // 4. system.cleanup (single concurrency daily cron at 03:00)
  await boss.work(
    QUEUE_NAMES.SYSTEM_CLEANUP,
    { localConcurrency: 1, batchSize: 1 },
    async (jobs) => {
      for (const job of jobs) {
        await runCleanupJob(job.id);
      }
    },
  );

  await boss.schedule(QUEUE_NAMES.SYSTEM_CLEANUP, "0 3 * * *", {}, { tz: "Asia/Shanghai" });

  logger.info(
    {
      parseConcurrency: env.WORKER_PARSE_CONCURRENCY,
      fastConcurrency: env.WORKER_FAST_CONCURRENCY,
      agentConcurrency: env.WORKER_AGENT_CONCURRENCY,
    },
    "[worker] all queues registered and listening",
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "[worker] draining active jobs...");
    try {
      await boss.stop({ graceful: true, timeout: 30_000 });
      await closeDb();
      logger.info("[worker] graceful shutdown complete");
      process.exit(0);
    } catch (err) {
      logger.error({ err }, "[worker] error during shutdown");
      process.exit(1);
    }
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  logger.fatal({ err }, "[worker] fatal startup error");
  process.exit(1);
});
