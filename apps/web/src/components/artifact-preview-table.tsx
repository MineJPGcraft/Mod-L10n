"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Search } from "lucide-react";

interface PreviewRow {
  namespace: string;
  key: string;
  source: string;
  target: string;
}

export function ArtifactPreviewTable({ artifactId }: { artifactId: string }) {
  const captionId = useId();
  const searchInputId = useId();

  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ q: query, limit: "200" });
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
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [artifactId, query]);

  return (
    <section className="space-y-4">
      <search>
        <form
          onSubmit={(e) => e.preventDefault()}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div className="relative min-w-64 flex-1">
            <label htmlFor={searchInputId} className="visually-hidden">
              搜索词条 Key、英文原文或中文译文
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
              placeholder="筛选键名、英文原文或中文译文…"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full rounded-xl border py-2 ps-10 pe-4"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-card)",
                color: "var(--text-primary)",
              }}
            />
          </div>
          <p className="text-sm" style={{ color: "var(--text-muted)" }} role="status" aria-live="polite">
            {loading ? "正在加载词条…" : `共匹配 ${total} 条（当前展示前 ${rows.length} 条）`}
          </p>
        </form>
      </search>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
        >
          {error}
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={captionId}
          className="table-wrapper"
        >
          <table className="bilingual-table text-sm">
            <caption id={captionId} className="visually-hidden">
              模组翻译词条中英对照表
            </caption>
            <thead>
              <tr>
                <th scope="col" className="w-1/3">
                  键名 (Key)
                </th>
                <th scope="col" className="w-1/3">
                  英文原文 (en_us)
                </th>
                <th scope="col" className="w-1/3">
                  简体中文译文 (zh_cn)
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={3} className="py-12 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-12 text-center" style={{ color: "var(--text-muted)" }}>
                    暂无匹配的翻译词条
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
      )}
    </section>
  );
}
