import Link from "next/link";
import { Download, Eye, Layers, PackageCheck, Search, Sparkles, Upload } from "lucide-react";
import {
  LOADER_LABELS,
  MOD_LOADERS,
  plazaQuerySchema,
} from "@mod-l10n/shared";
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
    pageSize: "18",
  });

  const [plaza, stats] = await Promise.all([
    queryPlazaArtifacts(parsedQuery),
    getPlazaStats(),
  ]);

  const totalPages = Math.max(1, Math.ceil(plaza.total / plaza.pageSize));

  return (
    <div className="space-y-8">
      {/* Hero Section */}
      <section
        className="rounded-3xl border p-6 sm:p-10"
        style={{
          borderColor: "var(--border-subtle)",
          background:
            "linear-gradient(135deg, color-mix(in srgb, var(--brand) 12%, var(--surface-card)), var(--surface-card) 65%)",
        }}
      >
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-3">
            <p
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: "color-mix(in srgb, var(--brand) 15%, transparent)",
                color: "var(--brand)",
              }}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI 工作流 · MC 标准译名词库 · 即下即用资源包</span>
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              Minecraft 模组自动汉化资源广场
            </h1>
            <p className="text-base" style={{ color: "var(--text-muted)" }}>
              搜索社区已完成的模组简体中文汉化资源包，或上传任意 Fabric / NeoForge / Forge 模组
              <code className="mx-1 rounded px-1.5 py-0.5 text-sm" style={{ backgroundColor: "var(--surface-elevated)" }}>
                .jar
              </code>
              文件，由 AI 结合标准术语库自动汉化并生成可直接拖入游戏的资源包。
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/upload"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl px-6 text-sm font-bold no-underline shadow-sm"
              style={{
                backgroundColor: "var(--brand)",
                color: "var(--brand-on)",
              }}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>上传模组自动汉化</span>
            </Link>
          </div>
        </div>

        <dl className="mt-8 grid grid-cols-3 gap-4 border-t pt-6" style={{ borderColor: "var(--border-subtle)" }}>
          <div>
            <dt className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              已收录汉化成品
            </dt>
            <dd className="mt-1 text-2xl font-bold">{stats.totalArtifacts.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              累计汉化词条
            </dt>
            <dd className="mt-1 text-2xl font-bold">{stats.totalEntries.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              资源包下载次数
            </dt>
            <dd className="mt-1 text-2xl font-bold">{stats.totalDownloads.toLocaleString()}</dd>
          </div>
        </dl>
      </section>

      {/* Search & Filter Form */}
      <search>
        <form
          action="/"
          method="GET"
          className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-12"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-card)",
          }}
        >
          <div className="sm:col-span-5">
            <label htmlFor="plaza-q" className="mb-1 block text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              搜索模组名称 / ModID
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
                placeholder="例如：Create、ae2、mekanism…"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full rounded-xl border py-2 ps-9 pe-3"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-elevated)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="plaza-loader" className="mb-1 block text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              模组加载器
            </label>
            <select
              id="plaza-loader"
              name="loader"
              defaultValue={parsedQuery.loader}
              className="w-full rounded-xl border px-3 py-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            >
              <option value="all">全部加载器</option>
              {MOD_LOADERS.map((loader) => (
                <option key={loader} value={loader}>
                  {LOADER_LABELS[loader]}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="plaza-mc" className="mb-1 block text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              MC 版本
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
              className="w-full rounded-xl border px-3 py-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 text-sm font-semibold"
              style={{
                backgroundColor: "var(--brand)",
                color: "var(--brand-on)",
              }}
            >
              筛选
            </button>
          </div>
        </form>
      </search>

      {/* Plaza Grid */}
      {plaza.dbUnavailable && (
        <div
          role="status"
          className="rounded-2xl border p-5 text-sm"
          style={{
            borderColor: "var(--warning)",
            backgroundColor: "color-mix(in srgb, var(--warning) 8%, var(--surface-card))",
          }}
        >
          当前尚未连接到 PostgreSQL 数据库。请配置 <code className="font-mono">.env</code> 中的{" "}
          <code className="font-mono">DATABASE_URL</code> 并运行{" "}
          <code className="font-mono">npm run db:migrate && npm run db:seed</code> 初始化数据库与标准译名库。
        </div>
      )}

      {plaza.items.length === 0 ? (
        <section
          className="flex flex-col items-center justify-center rounded-2xl border px-6 py-16 text-center"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-card)",
          }}
        >
          <PackageCheck className="mb-3 h-12 w-12" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
          <h2 className="text-lg font-bold">暂无匹配的汉化资源包</h2>
          <p className="mt-1 max-w-md text-sm" style={{ color: "var(--text-muted)" }}>
            你可以调整筛选条件，或者直接上传模组 .jar 文件，几分钟内生成全新的汉化资源包并自动发布到广场。
          </p>
          <Link
            href="/upload"
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold no-underline"
            style={{
              backgroundColor: "var(--brand)",
              color: "var(--brand-on)",
            }}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>立即上传第一个模组</span>
          </Link>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="list">
          {plaza.items.map((item) => (
            <li
              key={item.artifactId}
              className="flex flex-col justify-between rounded-2xl border p-5 transition-shadow hover:shadow-md"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-card)",
              }}
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className="rounded-md px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--brand) 14%, transparent)",
                      color: "var(--brand)",
                    }}
                  >
                    {LOADER_LABELS[item.loader]}
                  </span>
                  <span
                    className="rounded-md border px-2 py-0.5"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-muted)",
                    }}
                  >
                    MC {item.mcVersion}
                  </span>
                  <span className="ms-auto" style={{ color: "var(--text-muted)" }}>
                    {item.entryCount} 条词条
                  </span>
                </div>

                <div>
                  <h2 className="text-lg font-bold leading-snug">
                    <Link
                      href={`/artifacts/${item.artifactId}`}
                      className="no-underline hover:underline"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {item.displayName}
                    </Link>
                  </h2>
                  <p className="mt-0.5 font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                    {item.modId} · v{item.modVersion}
                  </p>
                </div>

                {item.description && (
                  <p className="line-clamp-2 text-sm" style={{ color: "var(--text-muted)" }}>
                    {item.description}
                  </p>
                )}
              </div>

              <div
                className="mt-5 flex items-center justify-between gap-2 border-t pt-4"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <span className="flex items-center gap-1 text-xs" style={{ color: "var(--text-muted)" }}>
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.downloadCount} 次下载
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/artifacts/${item.artifactId}`}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold no-underline"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>预览</span>
                  </Link>
                  <a
                    href={`/api/artifacts/${item.artifactId}/download`}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold no-underline"
                    style={{
                      backgroundColor: "var(--brand)",
                      color: "var(--brand-on)",
                    }}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>下载</span>
                  </a>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <nav aria-label="分页导航" className="flex items-center justify-center gap-2">
          {parsedQuery.page > 1 && (
            <Link
              href={`/?q=${encodeURIComponent(parsedQuery.q)}&loader=${parsedQuery.loader}&mcVersion=${encodeURIComponent(parsedQuery.mcVersion)}&page=${parsedQuery.page - 1}`}
              className="rounded-lg border px-4 py-2 text-sm font-medium no-underline"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              上一页
            </Link>
          )}
          <span className="px-3 text-sm" style={{ color: "var(--text-muted)" }}>
            第 {parsedQuery.page} / {totalPages} 页
          </span>
          {parsedQuery.page < totalPages && (
            <Link
              href={`/?q=${encodeURIComponent(parsedQuery.q)}&loader=${parsedQuery.loader}&mcVersion=${encodeURIComponent(parsedQuery.mcVersion)}&page=${parsedQuery.page + 1}`}
              className="rounded-lg border px-4 py-2 text-sm font-medium no-underline"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              下一页
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
