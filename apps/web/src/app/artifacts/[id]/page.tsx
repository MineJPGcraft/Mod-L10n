import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, Download, Layers, Package } from "lucide-react";
import { buildModGroupHref, LOADER_LABELS, type ModLoader } from "@mod-l10n/shared";
import { ArtifactPreviewTable } from "@/components/artifact-preview-table";
import { PackSelectButton } from "@/components/pack-select-button";
import { getArtifactDetail } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await getArtifactDetail(id).catch(() => null);
  if (!detail) return { title: "汉化包详情" };
  return {
    title: `${detail.version.displayName} v${detail.version.modVersion} 简体中文汉化包`,
  };
}

export default async function ArtifactDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getArtifactDetail(id).catch(() => null);
  if (!detail) {
    notFound();
  }

  const loader = detail.version.loader as ModLoader;
  const metaJson = detail.version.metaJson as {
    builtinTranslation?: { extracted?: boolean; reason?: string };
  } | null;
  const isBuiltinExtracted = Boolean(metaJson?.builtinTranslation?.extracted);
  const displayWarnings = isBuiltinExtracted
    ? detail.artifact.qualityWarnings.filter((w) => !w.includes("已内置有效的简体中文翻译"))
    : detail.artifact.qualityWarnings;

  const modGroupHref = buildModGroupHref(detail.version.displayName);

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={modGroupHref}
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium no-underline hover:underline"
          style={{ color: "var(--text-muted)" }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>查看 {detail.version.displayName} 全部版本</span>
        </Link>
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium no-underline hover:underline"
          style={{ color: "var(--text-muted)" }}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>返回资源广场</span>
        </Link>
      </div>

      <section className="surface-card rounded-2xl p-5 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className="rounded-md px-2.5 py-0.5 font-semibold"
                style={{
                  backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
                  color: "var(--brand)",
                }}
              >
                {LOADER_LABELS[loader]}
              </span>
              <span
                className="rounded-md px-2.5 py-0.5 font-medium"
                style={{
                  backgroundColor: "var(--surface-elevated)",
                  color: "var(--text-secondary)",
                }}
              >
                MC {detail.version.mcVersion}
              </span>
              {isBuiltinExtracted && (
                <span
                  className="rounded-md px-2.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor: "color-mix(in oklab, var(--success) 12%, transparent)",
                    color: "var(--success)",
                  }}
                >
                  原版内置中文提取
                </span>
              )}
              <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
                {detail.artifact.entryCount.toLocaleString()} 条词条 ·{" "}
                {detail.artifact.downloadCount.toLocaleString()} 次下载
              </span>
            </div>

            <h1 className="page-title break-words">
              {detail.version.displayName}{" "}
              <span className="font-normal" style={{ color: "var(--text-muted)" }}>
                v{detail.version.modVersion}
              </span>
            </h1>

            {detail.mod.description && (
              <p className="max-w-2xl text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
                {detail.mod.description}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-start lg:items-end">
            <div className="flex flex-wrap gap-2">
              <PackSelectButton
                item={{
                  artifactId: detail.artifact.id,
                  modId: detail.version.modId,
                  displayName: detail.version.displayName,
                  modVersion: detail.version.modVersion,
                  mcVersion: detail.version.mcVersion,
                  loader,
                  targetLang: detail.artifact.targetLang,
                  langFormat: detail.version.langFormat === "lang" ? "lang" : "json",
                }}
              />
              <a
                href={`/api/artifacts/${detail.artifact.id}/download`}
                className="btn-primary text-sm"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>下载汉化资源包 (.zip)</span>
              </a>
            </div>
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

        {isBuiltinExtracted && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs sm:text-sm"
            style={{
              borderColor: "color-mix(in oklab, var(--brand) 38%, var(--border-subtle))",
              backgroundColor: "color-mix(in oklab, var(--brand) 6%, var(--surface-card))",
            }}
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: "var(--brand)" }}
              aria-hidden="true"
            />
            <span style={{ color: "var(--text-secondary)" }}>
              该资源包直接提取自模组原版自带的简体中文语言文件，未经过 AI 二次翻译。
            </span>
          </div>
        )}

        {displayWarnings.length > 0 && (
          <details
            className="disclosure-box mt-5 rounded-xl border px-4 py-2 text-xs sm:text-sm"
            style={{
              borderColor: "color-mix(in oklab, var(--warning) 45%, var(--border-subtle))",
              backgroundColor: "color-mix(in oklab, var(--warning) 6%, var(--surface-card))",
            }}
          >
            <summary style={{ color: "var(--warning)" }}>
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>注意事项（{displayWarnings.length}）</span>
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            </summary>
            <ul
              className="mt-2 list-disc space-y-1 pb-2 ps-5 text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              {displayWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <div className="space-y-4">
        <h2 className="text-lg font-bold sm:text-xl">词条对照预览</h2>
        <ArtifactPreviewTable artifactId={detail.artifact.id} />
      </div>
    </div>
  );
}
