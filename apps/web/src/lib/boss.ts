import { PgBoss } from "pg-boss";
import { getEnv, QUEUE_NAMES } from "@mod-l10n/shared";

let bossPromise: Promise<PgBoss> | null = null;

/**
 * Lazy singleton PgBoss producer for the Next.js Web server.
 * Only enqueues jobs (does not run worker loops inside the web process).
 */
export async function getBossProducer(): Promise<PgBoss> {
  if (!bossPromise) {
    bossPromise = (async () => {
      const env = getEnv();
      const boss = new PgBoss({
        connectionString: env.DATABASE_URL,
      });
      boss.on("error", (err) => {
        console.error("[web:pg-boss] error:", err);
      });
      await boss.start();
      for (const name of Object.values(QUEUE_NAMES)) {
        await boss.createQueue(name);
      }
      return boss;
    })();
  }
  return bossPromise;
}
