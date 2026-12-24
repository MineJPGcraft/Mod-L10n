import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { decodeModGroupSlug } from "@mod-l10n/shared";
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
    title: `${detail.displayName} 简体中文汉化包（共 ${detail.versions.length} 个模组版本）`,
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

  const initialMcVersion = typeof sp.mcVersion === "string" ? sp.mcVersion : "";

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
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className="rounded-md px-2.5 py-0.5 font-semibold tabular-nums"
              style={{
                backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                color: "var(--brand)",
              }}
            >
              {detail.versions.length} 个模组版本
            </span>
            <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
              约 {detail.maxEntryCount.toLocaleString()} 条词条 · 累计{" "}
              {detail.totalDownloads.toLocaleString()} 次下载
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
              className="max-w-3xl text-sm leading-relaxed"
              style={{ color: "var(--text-muted)" }}
            >
              {detail.description}
            </p>
          )}
        </div>
      </section>

      <ModVersionsBrowser
        modName={detail.displayName}
        versions={detail.versions}
        initialMcVersion={initialMcVersion}
      />
    </div>
  );
}
