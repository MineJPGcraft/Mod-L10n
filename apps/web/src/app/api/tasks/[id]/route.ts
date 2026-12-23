import { NextResponse } from "next/server";
import { getTaskSnapshot } from "@/lib/data";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const snapshot = await getTaskSnapshot(id);
    if (!snapshot) {
      return NextResponse.json({ message: "任务不存在" }, { status: 404 });
    }
    return NextResponse.json(snapshot);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "查询任务失败" },
      { status: 500 },
    );
  }
}
