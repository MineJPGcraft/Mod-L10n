import { NextResponse } from "next/server";
import { plazaQuerySchema } from "@mod-l10n/shared";
import { queryPlazaArtifacts, queryPlazaModGroups } from "@/lib/data";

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

  const groupBy = searchParams.get("groupBy") === "artifact" ? "artifact" : "mod";
  const data =
    groupBy === "artifact"
      ? await queryPlazaArtifacts(parsed.data)
      : await queryPlazaModGroups(parsed.data);

  return NextResponse.json({ groupBy, ...data });
}
