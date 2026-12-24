import { NextResponse } from "next/server";
import { ERROR_CODES } from "@mod-l10n/shared";
import { getServerSession } from "@/lib/auth";
import { getUserQuotaUsage } from "@/lib/quota";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession();
  const userId = session?.user?.id;

  if (!userId) {
    return NextResponse.json(
      {
        errorCode: ERROR_CODES.UNAUTHORIZED,
        message: "请先登录后查看个人翻译额度",
      },
      {
        status: 401,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      },
    );
  }

  try {
    const quota = await getUserQuotaUsage(userId);
    return NextResponse.json(quota, {
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "查询额度失败" },
      { status: 500 },
    );
  }
}
