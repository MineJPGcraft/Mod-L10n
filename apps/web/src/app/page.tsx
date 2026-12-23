import Link from "next/link";
import { Download, ExternalLink, Eye, Package, RotateCcw, Search, Upload } from "lucide-react";
import { LOADER_LABELS, MOD_LOADERS, plazaQuerySchema } from "@mod-l10n/shared";
import { PackSelectButton } from "@/components/pack-select-button";
import { Pagination } from "@/components/pagination";
import { getPlazaStats, queryPlazaArtifacts } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function PlazaHomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const parsedQuery = plazaQuerySchema.parse({
    q: typeof sp.q === "string" ? sp.q : "",
    loader: typeof sp.loader === "string" ? sp.loader : "all",
    mcVersion: typeof sp.mcVersion === "string" ? sp.mcVersion : "",
    page: typeof sp.page === "string" ? sp.page : "1",
    pageSize: "12",
  });

  const [plaza, stats] = await Promise.all([
    queryPlazaArtifacts(parsedQuery),
    getPlazaStats(),
  ]);

  const hasFilters =
    Boolean(parsedQuery.q) ||
    parsedQuery.loader !== "all" ||
    Boolean(parsedQuery.mcVersion);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Compact, content-first Hero */}
      <section className="surface-card rounded-2xl p-5 sm:p-8">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2.5">
            <a
              href="https://mcjpg.org"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold no-underline transition-colors hover:border-[var(--brand)]"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-secondary)",
              }}
            >
              <img
                src="/logo.png"
                alt=""
                width={18}
                height={18}
                aria-hidden="true"
                className="h-4.5 w-4.5 shrink-0 rounded object-contain"
              />
              <span>MCJPG 组织 · 社区公益服务</span>
              <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
            </a>
            <h1 className="hero-title">Minecraft 模组汉化资源广场</h1>
            <p className="text-sm sm:text-base" style={{ color: "var(--text-muted)" }}>
              搜索并下载模组简体中文资源包，或上传本地{" "}
              <code
                className="rounded px-1.5 py-0.5 font-mono text-xs sm:text-sm"
                style={{ backgroundColor: "var(--surface-elevated)", color: "var(--text-primary)" }}
              >
                .jar
              </code>{" "}
              文件自动生成。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/upload" className="btn-primary w-full text-sm sm:w-auto">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>上传模组汉化</span>
            </Link>
          </div>
        </div>

        <dl
          className="mt-6 grid grid-cols-3 gap-3 border-t pt-5 sm:gap-6"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div>
            <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
              汉化资源包
            </dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums sm:text-2xl">
              {stats.totalArtifacts.toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
              收录词条
            </dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums sm:text-2xl">
              {stats.totalEntries.toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
              累计下载
            </dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums sm:text-2xl">
              {stats.totalDownloads.toLocaleString()}
            </dd>
          </div>
        </dl>
      </section>

      {/* Search & Filter */}
      <search>
        <form
          action="/"
          method="GET"
          className="surface-card grid gap-3 rounded-2xl p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-5">
            <label
              htmlFor="plaza-q"
              className="mb-1 block text-xs font-semibold"
              style={{ color: "var(--text-muted)" }}
            >
              关键词
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
                aria-hidden="true"
              />
              <input
                id="plaza-q"
                name="q"
                type="search"
                defaultValue={parsedQuery.q}
                placeholder="模组名称或 ModID，如 Sodium、Create…"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="field-input w-full rounded-xl py-2 ps-9 pe-3"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:col-span-5">
            <div>
              <label
                htmlFor="plaza-loader"
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                加载器
              </label>
              <select
                id="plaza-loader"
                name="loader"
                defaultValue={parsedQuery.loader}
                className="field-input w-full rounded-xl px-3 py-2"
              >
                <option value="all">全部</option>
                {MOD_LOADERS.map((loader) => (
                  <option key={loader} value={loader}>
                    {LOADER_LABELS[loader]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="plaza-mc"
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                游戏版本
              </label>
              <input
                id="plaza-mc"
                name="mcVersion"
                type="text"
                defaultValue={parsedQuery.mcVersion}
                placeholder="如 1.21.1"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="field-input w-full rounded-xl px-3 py-2"
              />
            </div>
          </div>

          <div className="flex items-end gap-2 sm:col-span-2">
            <button type="submit" className="btn-primary flex-1 text-sm">
              筛选
            </button>
            {hasFilters && (
              <Link
                href="/"
                aria-label="重置筛选条件"
                title="重置筛选条件"
                className="btn-secondary px-2.5"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </form>
      </search>

      {/* Friendly Service Notice */}
      {plaza.dbUnavailable && (
        <div
          role="status"
          className="rounded-2xl border p-4 text-sm"
          style={{
            borderColor: "var(--warning)",
            backgroundColor: "color-mix(in oklab, var(--warning) 8%, var(--surface-card))",
            color: "var(--text-primary)",
          }}
        >
          暂时无法加载资源列表，请稍后刷新重试。
        </div>
      )}

      {/* Results Grid */}
      {plaza.items.length === 0 ? (
        <section className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-16 text-center">
          <Package
            className="mb-3 h-11 w-11"
            style={{ color: "var(--text-muted)" }}
            aria-hidden="true"
          />
          <h2 className="text-lg font-bold">
            {hasFilters ? "没有找到匹配的汉化包" : "还没有收录汉化资源包"}
          </h2>
          <p className="mt-1.5 max-w-md text-sm" style={{ color: "var(--text-muted)" }}>
            {hasFilters
              ? "可以尝试更换关键词或放宽版本筛选条件。"
              : "上传任意模组 .jar 文件，生成完成后将自动展示在这里。"}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {hasFilters && (
              <Link href="/" className="btn-secondary text-sm">
                查看全部资源
              </Link>
            )}
            <Link href="/upload" className="btn-primary text-sm">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>上传模组</span>
            </Link>
          </div>
        </section>
      ) : (
        <>
          <ul className="plaza-grid" role="list">
            {plaza.items.map((item) => (
              <li key={item.artifactId} className="plaza-card">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span
                    className="rounded-md px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                      color: "var(--brand)",
                    }}
                  >
                    {LOADER_LABELS[item.loader]}
                  </span>
                  <span
                    className="rounded-md px-2 py-0.5 font-medium"
                    style={{
                      backgroundColor: "var(--surface-elevated)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    MC {item.mcVersion}
                  </span>
                  <span className="ms-auto tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {item.entryCount.toLocaleString()} 条
                  </span>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <h2 className="text-base font-bold leading-snug">
                    <Link
                      href={`/artifacts/${item.artifactId}`}
                      className="no-underline hover:underline"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {item.displayName}
                    </Link>
                  </h2>
                  <p className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                    v{item.modVersion}
                  </p>
                  {item.description && (
                    <p
                      className="line-clamp-2 text-sm leading-relaxed"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {item.description}
                    </p>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-t pt-3.5"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {item.downloadCount.toLocaleString()} 次下载
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PackSelectButton
                      compact
                      item={{
                        artifactId: item.artifactId,
                        modId: item.modId,
                        displayName: item.displayName,
                        modVersion: item.modVersion,
                        mcVersion: item.mcVersion,
                        loader: item.loader,
                        targetLang: item.targetLang,
                      }}
                    />
                    <Link
                      href={`/artifacts/${item.artifactId}`}
                      className="btn-secondary min-h-9 px-2.5 py-1 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>预览</span>
                    </Link>
                    <a
                      href={`/api/artifacts/${item.artifactId}/download`}
                      className="btn-primary min-h-9 px-2.5 py-1 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>下载</span>
                    </a>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <Pagination
            page={plaza.page}
            pageSize={plaza.pageSize}
            total={plaza.total}
            basePath="/"
            query={{
              q: parsedQuery.q,
              loader: parsedQuery.loader,
              mcVersion: parsedQuery.mcVersion,
            }}
            ariaLabel="资源广场分页"
          />
        </>
      )}
    </div>
  );
}
