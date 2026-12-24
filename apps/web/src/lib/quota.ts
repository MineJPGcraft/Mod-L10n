import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { getDb, translationTasks, userDailyQuotaLedger } from "@mod-l10n/db";
import {
  ACTIVE_TASK_STATUSES,
  buildQuotaBucket,
  getEnv,
  getNextResetAtUtc8,
  getStartOfDayUtc8,
  getUsageDateUtc8,
  type UserQuotaSummary,
} from "@mod-l10n/shared";

/**
 * Computes a user's real-time usage across all three quotas:
 * - Concurrent active tasks
 * - Daily completed AI translation tasks (UTC+8 calendar day; excludes failed, cancelled, instant reuse & built-in extraction; preserves deleted completed tasks)
 * - Daily actually translated entries (UTC+8 calendar day; sums progressDone across all AI tasks including cancelled/failed/deleted tasks)
 */
export async function getUserQuotaUsage(userId: string): Promise<UserQuotaSummary> {
  const env = getEnv();
  const db = getDb();
  const dayStart = getStartOfDayUtc8();
  const usageDate = getUsageDateUtc8();
  const resetAt = getNextResetAtUtc8();

  const [[activeRow], [dailyTaskRow], [dailyEntryRow], ledgerRow] = await Promise.all([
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
    db
      .select({
        deletedCompletedTasks: userDailyQuotaLedger.deletedCompletedTasks,
        deletedTranslatedEntries: userDailyQuotaLedger.deletedTranslatedEntries,
      })
      .from(userDailyQuotaLedger)
      .where(
        and(
          eq(userDailyQuotaLedger.userId, userId),
          eq(userDailyQuotaLedger.usageDate, usageDate),
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null)
      .catch(() => null),
  ]);

  const completedTasksToday =
    (dailyTaskRow?.count ?? 0) + (ledgerRow?.deletedCompletedTasks ?? 0);
  const translatedEntriesToday =
    (dailyEntryRow?.used ?? 0) + (ledgerRow?.deletedTranslatedEntries ?? 0);

  return {
    concurrentTasks: buildQuotaBucket(activeRow?.count ?? 0, env.USER_MAX_CONCURRENT_TASKS),
    dailyTasks: buildQuotaBucket(completedTasksToday, env.USER_DAILY_TASK_LIMIT),
    dailyEntries: buildQuotaBucket(translatedEntriesToday, env.USER_DAILY_ENTRY_LIMIT),
    resetAt: resetAt.toISOString(),
  };
}
