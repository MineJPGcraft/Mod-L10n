import { NextResponse } from "next/server";
import { ensureArtifactPackDownloadUrl } from "@/lib/data";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") ?? "redirect";

  try {
    const result = await ensureArtifactPackDownloadUrl(id);
    if (mode === "json") {
      return NextResponse.json(result);
    }
    return NextResponse.redirect(result.downloadUrl, 302);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "生成下载链接失败" },
      { status: 404 },
    );
  }
}
