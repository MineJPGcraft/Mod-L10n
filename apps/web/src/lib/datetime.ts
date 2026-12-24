export const DEFAULT_TIMEZONE = "Asia/Shanghai";

export interface FormatDateTimeOptions {
  includeYear?: boolean;
  includeSeconds?: boolean;
}

/**
 * Formats a Date or ISO timestamp string strictly in UTC+8 (Asia/Shanghai)
 * so SSR (UTC Docker containers) and browsers always render consistent Beijing time.
 */
export function formatDateTimeCN(
  input: Date | string,
  options: FormatDateTimeOptions = {},
): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const formatter = new Intl.DateTimeFormat("zh-CN", {
    timeZone: DEFAULT_TIMEZONE,
    hour12: false,
    ...(options.includeYear ? { year: "numeric" } : {}),
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(options.includeSeconds ? { second: "2-digit" } : {}),
  });

  return formatter.format(date);
}
