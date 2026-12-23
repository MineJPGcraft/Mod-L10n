import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@mod-l10n/shared";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

let poolInstance: Pool | null = null;
let dbInstance: AppDatabase | null = null;

export function getPool(): Pool {
  if (!poolInstance) {
    const env = getEnv();
    poolInstance = new Pool({
      connectionString: env.DATABASE_URL,
      max: env.DATABASE_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return poolInstance;
}

export function getDb(): AppDatabase {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
}

export async function closeDb(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbInstance = null;
  }
}
