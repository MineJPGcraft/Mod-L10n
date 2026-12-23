"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationBaseProps {
  page: number;
  pageSize: number;
  total: number;
  ariaLabel?: string;
}

type PaginationProps =
  | (PaginationBaseProps & {
      basePath: string;
      query?: Record<string, string | undefined>;
      pageParam?: string;
      onPageChange?: never;
    })
  | (PaginationBaseProps & {
      onPageChange: (targetPage: number) => void;
      basePath?: never;
      query?: never;
      pageParam?: never;
    });

function buildPageRange(current: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}

function buildUrl(
  basePath: string,
  query: Record<string, string | undefined> | undefined,
  pageParam: string,
  targetPage: number,
): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== "" && v !== "all") {
        params.set(k, v);
      }
    }
  }
  if (targetPage > 1) {
    params.set(pageParam, String(targetPage));
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function Pagination(props: PaginationProps) {
  const { page, pageSize, total, ariaLabel = "分页导航" } = props;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) {
    return null;
  }

  const clampedPage = Math.min(Math.max(1, page), totalPages);
  const range = buildPageRange(clampedPage, totalPages);
  const startItem = total === 0 ? 0 : (clampedPage - 1) * pageSize + 1;
  const endItem = Math.min(total, clampedPage * pageSize);

  const renderAction = (
    targetPage: number,
    content: React.ReactNode,
    options: { disabled?: boolean; active?: boolean; ariaLabel?: string },
  ) => {
    const baseStyle: React.CSSProperties = options.active
      ? {
          backgroundColor: "var(--brand)",
          color: "var(--brand-on)",
          borderColor: "var(--brand)",
        }
      : {
          backgroundColor: "var(--surface-card)",
          color: "var(--text-primary)",
          borderColor: "var(--border-subtle)",
        };

    const classes =
      "inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-xl border px-3 text-sm font-medium no-underline transition-colors";

    if (options.disabled) {
      return (
        <span
          aria-disabled="true"
          className={`${classes} pointer-events-none opacity-45`}
          style={baseStyle}
        >
          {content}
        </span>
      );
    }

    if ("basePath" in props && props.basePath) {
      const href = buildUrl(
        props.basePath,
        props.query,
        props.pageParam ?? "page",
        targetPage,
      );
      return (
        <Link
          href={href}
          aria-current={options.active ? "page" : undefined}
          aria-label={options.ariaLabel}
          className={`${classes} hover:border-[var(--brand)]`}
          style={baseStyle}
        >
          {content}
        </Link>
      );
    }

    const onPageChange = "onPageChange" in props ? props.onPageChange : undefined;

    return (
      <button
        type="button"
        onClick={() => onPageChange?.(targetPage)}
        aria-current={options.active ? "page" : undefined}
        aria-label={options.ariaLabel}
        className={`${classes} cursor-pointer hover:border-[var(--brand)]`}
        style={baseStyle}
      >
        {content}
      </button>
    );
  };

  return (
    <nav
      aria-label={ariaLabel}
      className="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row"
    >
      <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
        第 {startItem}–{endItem} 项，共 {total.toLocaleString()} 项
      </p>

      <div className="flex items-center gap-1.5">
        {renderAction(
          clampedPage - 1,
          <>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">上一页</span>
          </>,
          {
            disabled: clampedPage <= 1,
            ariaLabel: "上一页",
          },
        )}

        <span
          className="px-2.5 text-sm font-medium sm:hidden"
          style={{ color: "var(--text-secondary)" }}
        >
          {clampedPage} / {totalPages}
        </span>

        <div className="hidden items-center gap-1.5 sm:flex">
          {range.map((entry, idx) =>
            entry === "ellipsis" ? (
              <span
                key={`e-${idx}`}
                aria-hidden="true"
                className="inline-flex min-w-8 items-center justify-center text-sm"
                style={{ color: "var(--text-muted)" }}
              >
                …
              </span>
            ) : (
              <span key={entry}>
                {renderAction(entry, entry, {
                  active: entry === clampedPage,
                  ariaLabel: `第 ${entry} 页`,
                })}
              </span>
            ),
          )}
        </div>

        {renderAction(
          clampedPage + 1,
          <>
            <span className="hidden sm:inline">下一页</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </>,
          {
            disabled: clampedPage >= totalPages,
            ariaLabel: "下一页",
          },
        )}
      </div>
    </nav>
  );
}
