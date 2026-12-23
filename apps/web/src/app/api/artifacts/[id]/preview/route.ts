import { NextResponse } from "next/server";
import { getR2Storage } from "@mod-l10n/storage";
import { getArtifactDetail, type StoredLangBundle } from "@/lib/data";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const filter = (searchParams.get("q") ?? "").trim().toLowerCase();
  const limit = Math.min(Number(searchParams.get("limit") ?? 100), 500);
  const offset = Math.max(Number(searchParams.get("offset") ?? 0), 0);

  try {
    const detail = await getArtifactDetail(id);
    if (!detail) {
      return NextResponse.json({ message: "翻译成品不存在" }, { status: 404 });
    }

    const storage = getR2Storage();
    const raw = await storage.getObjectText(detail.artifact.langR2Key);
    const bundle = JSON.parse(raw) as StoredLangBundle;

    const rows: Array<{ namespace: string; key: string; source: string; target: string }> = [];
    for (const [namespace, translatedMap] of Object.entries(bundle.namespaces)) {
      const sourceMap = bundle.sourceNamespaces?.[namespace] ?? {};
      for (const [key, target] of Object.entries(translatedMap)) {
        const source = sourceMap[key] ?? "";
        if (
          filter &&
          !key.toLowerCase().includes(filter) &&
          !source.toLowerCase().includes(filter) &&
          !target.toLowerCase().includes(filter)
        ) {
          continue;
        }
        rows.push({ namespace, key, source, target });
      }
    }

    return NextResponse.json({
      artifactId: detail.artifact.id,
      modName: detail.version.displayName,
      modId: detail.version.modId,
      modVersion: detail.version.modVersion,
      mcVersion: detail.version.mcVersion,
      loader: detail.version.loader,
      total: rows.length,
      items: rows.slice(offset, offset + limit),
    });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "加载预览失败" },
      { status: 500 },
    );
  }
}
