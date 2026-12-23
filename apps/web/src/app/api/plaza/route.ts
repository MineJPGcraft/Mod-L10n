import { NextResponse } from "next/server";
import { plazaQuerySchema } from "@mod-l10n/shared";
import { queryPlazaArtifacts } from "@/lib/data";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = plazaQuerySchema.safeParse({
    q: searchParams.get("q") ?? "",
    loader: searchParams.get("loader") ?? "all",
    mcVersion: searchParams.get("mcVersion") ?? "",
    page: searchParams.get("page") ?? "1",
    pageSize: searchParams.get("pageSize") ?? "18",
  });

  if (!parsed.success) {
    return NextResponse.json({ message: "查询参数不合法" }, { status: 400 });
  }

  const data = await queryPlazaArtifacts(parsed.data);
  return NextResponse.json(data);
}
