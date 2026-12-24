const UTC8_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface QuotaBucket {
  used: number;
  limit: number;
  remaining: number;
}

export interface UserQuotaSummary {
  concurrentTasks: QuotaBucket;
  dailyTasks: QuotaBucket;
  dailyEntries: QuotaBucket;
  resetAt: string;
}

/**
 * Returns the UTC Date corresponding to 00:00:00 of the current day in UTC+8 (Asia/Shanghai).
 */
export function getStartOfDayUtc8(now: Date = new Date()): Date {
  const shifted = now.getTime() + UTC8_OFFSET_MS;
  const dayStartUtc8AsUtc = Math.floor(shifted / DAY_MS) * DAY_MS;
  return new Date(dayStartUtc8AsUtc - UTC8_OFFSET_MS);
}

/**
 * Returns the UTC Date corresponding to the next 00:00:00 reset in UTC+8 (Asia/Shanghai).
 */
export function getNextResetAtUtc8(now: Date = new Date()): Date {
  return new Date(getStartOfDayUtc8(now).getTime() + DAY_MS);
}

/**
 * Returns the calendar date string (YYYY-MM-DD) in UTC+8 (Asia/Shanghai).
 */
export function getUsageDateUtc8(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + UTC8_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function buildQuotaBucket(used: number, limit: number): QuotaBucket {
  const safeUsed = Math.max(0, Math.floor(used));
  const safeLimit = Math.max(1, Math.floor(limit));
  return {
    used: safeUsed,
    limit: safeLimit,
    remaining: Math.max(0, safeLimit - safeUsed),
  };
}
