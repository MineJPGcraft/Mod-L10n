import { NextResponse } from "next/server";
import { resolveArtifactPackDownload } from "@/lib/data";

const SAFE_MC_VERSION_RE = /^[0-9a-zA-Z._+-]{1,32}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") ?? "redirect";
  const rawMcVersion = searchParams.get("mcVersion")?.trim() ?? "";

  if (rawMcVersion && !SAFE_MC_VERSION_RE.test(rawMcVersion)) {
    return NextResponse.json({ message: "目标游戏版本参数不合法" }, { status: 400 });
  }

  try {
    const result = await resolveArtifactPackDownload(id, rawMcVersion || null);

    if (result.kind === "redirect") {
      if (mode === "json") {
        return NextResponse.json({
          downloadUrl: result.downloadUrl,
          fileName: result.fileName,
          rebuilt: result.rebuilt,
        });
      }
      return NextResponse.redirect(result.downloadUrl, 302);
    }

    if (mode === "json") {
      return NextResponse.json({
        downloadUrl: `/api/artifacts/${id}/download?mcVersion=${encodeURIComponent(result.targetMcVersion)}`,
        fileName: result.fileName,
        rebuilt: true,
      });
    }

    return new Response(Buffer.from(result.zipBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${result.fileName}"; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
        "Content-Length": String(result.zipBytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Target-Mc-Version": result.targetMcVersion,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "生成下载链接失败" },
      { status: 404 },
    );
  }
}
