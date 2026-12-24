import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin";
import { reindexAllArtifacts } from "@/lib/reindex";

const reindexBodySchema = z
  .object({
    verifyR2Bundles: z.boolean().optional().default(true),
    invalidatePackCache: z.boolean().optional().default(true),
    deduplicateByModVersion: z.boolean().optional().default(true),
  })
  .optional()
  .default({
    verifyR2Bundles: true,
    invalidatePackCache: true,
    deduplicateByModVersion: true,
  });

/**
 * Manually re-indexes all translated artifacts so upgrades to deduplication rules,
 * plaza grouping, and resource pack formats take effect immediately on historical items.
 */
export async function POST(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const rawBody = await request.json().catch(() => undefined);
  const parsed = reindexBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ message: "重索引参数不合法" }, { status: 400 });
  }

  try {
    const report = await reindexAllArtifacts(parsed.data);
    return NextResponse.json({
      ok: true,
      report,
      message: `重索引完成：扫描 ${report.scannedArtifacts} 个成品，规范化 ${report.normalizedVersions} 条元数据，对齐 ${report.deduplicatedReplicas} 个重复版本副本，失效 ${report.invalidatedPackCaches} 个旧缓存（耗时 ${report.durationMs} ms）`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        message: err instanceof Error ? err.message : "重新索引成品失败，请稍后重试",
      },
      { status: 500 },
    );
  }
}
