import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Eye, Package } from "lucide-react";
import { decodeModGroupSlug, LOADER_LABELS } from "@mod-l10n/shared";
import { ModVersionsBrowser } from "@/components/mod-versions-browser";
import { getModGroupDetail } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const groupKey = decodeModGroupSlug(slug);
  const detail = await getModGroupDetail(groupKey).catch(() => null);
  if (!detail) return { title: "模组汉化详情" };
  return {
    title: `${detail.displayName} 简体中文汉化包（共 ${detail.versions.length} 个版本）`,
  };
}

export default async function ModDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const groupKey = decodeModGroupSlug(slug);
  const detail = await getModGroupDetail(groupKey).catch(() => null);

  if (!detail) {
    notFound();
  }

  const initialLoader = typeof sp.loader === "string" ? sp.loader : "all";
  const initialMcVersion = typeof sp.mcVersion === "string" ? sp.mcVersion : "";

  const recommended =
    detail.versions.find(
      (v) =>
        (initialLoader === "all" || v.loader === initialLoader) &&
        (!initialMcVersion ||
          v.mcVersion.toLowerCase().includes(initialMcVersion.trim().toLowerCase())),
    ) ?? detail.versions[0]!;

  return (
    <div className="space-y-6 sm:space-y-8">
      <Link
        href="/"
        className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium no-underline hover:underline"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>返回资源广场</span>
      </Link>

      <section className="surface-card rounded-2xl p-5 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {detail.loaders.map((loader) => (
                <span
                  key={loader}
                  className="rounded-md px-2.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                    color: "var(--brand)",
                  }}
                >
                  {LOADER_LABELS[loader]}
                </span>
              ))}
              <span
                className="rounded-md px-2.5 py-0.5 font-medium tabular-nums"
                style={{
                  backgroundColor: "var(--surface-elevated)",
                  color: "var(--text-secondary)",
                }}
              >
                {detail.versions.length} 个汉化版本
              </span>
              <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
                累计 {detail.totalDownloads.toLocaleString()} 次下载
              </span>
            </div>

            <div className="space-y-1.5">
              <h1 className="page-title break-words">{detail.displayName}</h1>
              <div className="flex flex-wrap items-center gap-1.5">
                {detail.modIds.map((modId) => (
                  <code
                    key={modId}
                    className="rounded-md px-2 py-0.5 font-mono text-xs"
                    style={{
                      backgroundColor: "var(--surface-elevated)",
                      color: "var(--text-muted)",
                    }}
                  >
                    {modId}
                  </code>
                ))}
              </div>
            </div>

            {detail.description && (
              <p
                className="max-w-2xl text-sm leading-relaxed"
                style={{ color: "var(--text-muted)" }}
              >
                {detail.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
              <span style={{ color: "var(--text-muted)" }}>覆盖版本：</span>
              {detail.mcVersions.map((mc) => (
                <span
                  key={mc}
                  className="rounded-md px-2 py-0.5 font-medium"
                  style={{
                    backgroundColor: "var(--surface-elevated)",
                    color: "var(--text-secondary)",
                  }}
                >
                  MC {mc}
                </span>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-start lg:items-end">
            <div className="flex flex-wrap gap-2">
              {detail.versions.length === 1 && (
                <Link
                  href={`/artifacts/${recommended.artifactId}`}
                  className="btn-secondary text-sm"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>词条预览</span>
                </Link>
              )}
              <a
                href={`/api/artifacts/${recommended.artifactId}/download`}
                className="btn-primary text-sm"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {detail.versions.length === 1 ? "下载汉化资源包 (.zip)" : "下载推荐版本 (.zip)"}
                </span>
              </a>
            </div>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {LOADER_LABELS[recommended.loader]} · MC {recommended.mcVersion} · v
              {recommended.modVersion}
            </p>
            <p
              className="flex items-center gap-1.5 text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              <Package className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                放入 <code className="font-mono">resourcepacks</code> 文件夹后在游戏内启用
              </span>
            </p>
          </div>
        </div>
      </section>

      <ModVersionsBrowser
        modName={detail.displayName}
        versions={detail.versions}
        availableLoaders={detail.loaders}
        availableMcVersions={detail.mcVersions}
        initialLoader={initialLoader}
        initialMcVersion={initialMcVersion}
      />
    </div>
  );
}
