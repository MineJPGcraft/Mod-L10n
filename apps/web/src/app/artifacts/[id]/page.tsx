import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Package } from "lucide-react";
import { LOADER_LABELS, type ModLoader } from "@mod-l10n/shared";
import { ArtifactPreviewTable } from "@/components/artifact-preview-table";
import { getArtifactDetail } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await getArtifactDetail(id).catch(() => null);
  if (!detail) return { title: "成品详情" };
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

  return (
    <div className="space-y-8">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium no-underline hover:underline"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>返回资源广场</span>
      </Link>

      <section
        className="rounded-3xl border p-6 sm:p-8"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-card)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className="rounded-md px-2.5 py-0.5 font-semibold"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--brand) 14%, transparent)",
                  color: "var(--brand)",
                }}
              >
                {LOADER_LABELS[loader]}
              </span>
              <span
                className="rounded-md border px-2.5 py-0.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                Minecraft {detail.version.mcVersion}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  color:
                    detail.artifact.qualityStatus === "verified"
                      ? "var(--brand)"
                      : "var(--warning)",
                }}
              >
                {detail.artifact.qualityStatus === "verified" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>占位符强校验通过</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>含少量回退提示</span>
                  </>
                )}
              </span>
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight">
              {detail.version.displayName} v{detail.version.modVersion}
            </h1>
            <p className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
              modId: {detail.version.modId} · 词条数: {detail.artifact.entryCount} · 下载次数:{" "}
              {detail.artifact.downloadCount}
            </p>
            {detail.mod.description && (
              <p className="max-w-2xl pt-1 text-sm" style={{ color: "var(--text-muted)" }}>
                {detail.mod.description}
              </p>
            )}
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <a
              href={`/api/artifacts/${detail.artifact.id}/download`}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl px-6 text-sm font-bold no-underline shadow-sm"
              style={{
                backgroundColor: "var(--brand)",
                color: "var(--brand-on)",
              }}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>下载汉化资源包 (.zip)</span>
            </a>
            <p className="flex items-center gap-1 text-xs" style={{ color: "var(--text-muted)" }}>
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              直接放入游戏 <code className="font-mono">resourcepacks/</code> 文件夹并在游戏中启用
            </p>
          </div>
        </div>

        {detail.artifact.qualityWarnings.length > 0 && (
          <div
            className="mt-5 rounded-xl border p-4 text-xs"
            style={{
              borderColor: "var(--warning)",
              backgroundColor: "color-mix(in srgb, var(--warning) 8%, transparent)",
            }}
          >
            <p className="font-semibold">质检提示：</p>
            <ul className="mt-1 list-disc space-y-0.5 ps-5">
              {detail.artifact.qualityWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="space-y-3">
        <h2 className="text-xl font-bold">词条中英对照预览</h2>
        <ArtifactPreviewTable artifactId={detail.artifact.id} />
      </div>
    </div>
  );
}
