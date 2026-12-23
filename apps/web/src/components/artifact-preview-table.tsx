"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Pagination } from "./pagination";

interface PreviewRow {
  namespace: string;
  key: string;
  source: string;
  target: string;
}

const PAGE_SIZE = 50;

export function ArtifactPreviewTable({ artifactId }: { artifactId: string }) {
  const captionId = useId();
  const searchInputId = useId();

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 240);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const offset = (page - 1) * PAGE_SIZE;
        const qs = new URLSearchParams({
          q: debouncedQuery,
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        const res = await fetch(`/api/artifacts/${artifactId}/preview?${qs}`, {
          signal: controller.signal,
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.message ?? "加载词条失败");
        }
        setRows(body.items ?? []);
        setTotal(body.total ?? 0);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setError(err instanceof Error ? err.message : "加载失败");
        }
      } finally {
        setLoading(false);
      }
    };

    void run();
    return () => controller.abort();
  }, [artifactId, debouncedQuery, page]);

  return (
    <section className="space-y-4">
      <search>
        <form
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="relative flex-1 sm:max-w-md">
            <label htmlFor={searchInputId} className="visually-hidden">
              搜索词条
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: "var(--text-muted)" }}
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="search"
              name="q"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索键名、英文原文或中文译文…"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="field-input w-full rounded-xl py-2 ps-10 pe-4"
            />
          </div>
          <p
            className="text-xs sm:text-sm"
            style={{ color: "var(--text-muted)" }}
            role="status"
            aria-live="polite"
          >
            {loading ? "正在加载…" : `共 ${total.toLocaleString()} 条词条`}
          </p>
        </form>
      </search>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{
            borderColor: "var(--danger)",
            color: "var(--danger)",
            backgroundColor: "color-mix(in oklab, var(--danger) 7%, transparent)",
          }}
        >
          {error}
        </div>
      ) : (
        <>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={captionId}
            className="table-wrapper"
          >
            <table className="bilingual-table text-sm">
              <caption id={captionId} className="visually-hidden">
                模组词条中英对照表
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="w-1/3">
                    键名
                  </th>
                  <th scope="col" className="w-1/3">
                    英文原文
                  </th>
                  <th scope="col" className="w-1/3">
                    简体中文译文
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={3} className="py-12 text-center">
                      <Loader2
                        className="mx-auto h-6 w-6 animate-spin"
                        style={{ color: "var(--brand)" }}
                      />
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={3}
                      className="py-12 text-center"
                      style={{ color: "var(--text-muted)" }}
                    >
                      暂无匹配的词条
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={`${row.namespace}:${row.key}`}>
                      <th scope="row">{row.key}</th>
                      <td lang="en" style={{ color: "var(--text-muted)" }}>
                        {row.source || "—"}
                      </td>
                      <td className="font-medium">{row.target}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onPageChange={setPage}
            ariaLabel="词条列表分页"
          />
        </>
      )}
    </section>
  );
}
