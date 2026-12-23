import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeDb, getPool } from "./client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function runMigrations() {
  const pool = getPool();
  const sqlFile = path.resolve(__dirname, "../drizzle/0000_init.sql");
  const ddl = await readFile(sqlFile, "utf-8");

  const client = await pool.connect();
  try {
    // Check pgvector version >= 0.8.7 warning
    const extCheck = await client.query<{ extversion: string }>(
      "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
    );
    const ver = extCheck.rows[0]?.extversion;
    if (ver) {
      console.log(`[db:migrate] detected pgvector version: ${ver}`);
    }

    await client.query(ddl);
    console.log("[db:migrate] schema initialized successfully.");
  } finally {
    client.release();
    await closeDb();
  }
}

runMigrations().catch((err) => {
  console.error("[db:migrate] failed:", err);
  process.exit(1);
});
