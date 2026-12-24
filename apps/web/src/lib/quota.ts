import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { getDb, translationTasks } from "@mod-l10n/db";
import {
  ACTIVE_TASK_STATUSES,
  buildQuotaBucket,
  getEnv,
  getNextResetAtUtc8,
  getStartOfDayUtc8,
  type UserQuotaSummary,
} from "@mod-l10n/shared";

/**
 * Computes a user's real-time usage across all three quotas:
 * - Concurrent active tasks
 * - Daily completed AI translation tasks (UTC+8 calendar day; excludes failed, cancelled, instant reuse & built-in extraction)
 * - Daily actually translated entries (UTC+8 calendar day; sums progressDone excluding instant reuse & built-in extraction)
 */
export async function getUserQuotaUsage(userId: string): Promise<UserQuotaSummary> {
  const env = getEnv();
  const db = getDb();
  const dayStart = getStartOfDayUtc8();
  const resetAt = getNextResetAtUtc8();

  const [[activeRow], [dailyTaskRow], [dailyEntryRow]] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.userId, userId),
          inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES]),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.userId, userId),
          gte(translationTasks.createdAt, dayStart),
          eq(translationTasks.status, "completed"),
          ne(translationTasks.mode, "builtin_extract"),
        ),
      ),
    db
      .select({
        used: sql<number>`coalesce(sum(${translationTasks.progressDone}), 0)::int`,
      })
      .from(translationTasks)
      .where(
        and(
          eq(translationTasks.userId, userId),
          gte(translationTasks.createdAt, dayStart),
          ne(translationTasks.mode, "builtin_extract"),
          ne(translationTasks.status, "reused_artifact"),
        ),
      ),
  ]);

  return {
    concurrentTasks: buildQuotaBucket(activeRow?.count ?? 0, env.USER_MAX_CONCURRENT_TASKS),
    dailyTasks: buildQuotaBucket(dailyTaskRow?.count ?? 0, env.USER_DAILY_TASK_LIMIT),
    dailyEntries: buildQuotaBucket(dailyEntryRow?.used ?? 0, env.USER_DAILY_ENTRY_LIMIT),
    resetAt: resetAt.toISOString(),
  };
}
