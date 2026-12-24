import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, translationArtifacts, translationTasks, user } from "@mod-l10n/db";
import { requireAdmin } from "@/lib/admin";

const patchUserSchema = z.object({
  role: z.enum(["user", "admin"]).optional(),
  banned: z.boolean().optional(),
  banReason: z.string().trim().max(200).nullable().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const db = getDb();

  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      banReason: user.banReason,
      createdAt: user.createdAt,
      taskCount: sql<number>`count(${translationTasks.id})::int`,
      reusedTaskCount: sql<number>`count(${translationTasks.id}) FILTER (WHERE ${translationTasks.status} = 'reused_artifact')::int`,
      artifactCount: sql<number>`(
        SELECT count(*)::int
        FROM ${translationArtifacts} a
        WHERE a.created_by_user_id = ${user.id}
          OR (
            a.created_by_user_id IS NULL
            AND EXISTS (
              SELECT 1 FROM ${translationTasks} t
              WHERE t.artifact_id = a.id
                AND t.status = 'completed'
                AND t.user_id = ${user.id}
            )
          )
      )`,
      totalTokens: sql<number>`coalesce(sum(${translationTasks.tokenUsed}), 0)::int`,
    })
    .from(user)
    .leftJoin(translationTasks, eq(translationTasks.userId, user.id))
    .where(eq(user.id, id))
    .groupBy(user.id)
    .limit(1);

  if (!row) {
    return NextResponse.json({ message: "用户不存在" }, { status: 404 });
  }

  return NextResponse.json({
    currentAdminId: authCheck.admin.id,
    user: {
      ...row,
      role: row.role === "admin" ? "admin" : "user",
      createdAt: row.createdAt.toISOString(),
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const parsed = patchUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ message: "参数不合法" }, { status: 400 });
  }

  // Prevent admin from locking themselves out
  if (id === authCheck.admin.id) {
    if (parsed.data.role === "user") {
      return NextResponse.json({ message: "不能取消当前登录账号自身的管理员权限" }, { status: 400 });
    }
    if (parsed.data.banned === true) {
      return NextResponse.json({ message: "不能封禁当前登录账号自身" }, { status: 400 });
    }
  }

  const db = getDb();
  const updateSet: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.role) updateSet.role = parsed.data.role;
  if (typeof parsed.data.banned === "boolean") {
    updateSet.banned = parsed.data.banned;
    if (!parsed.data.banned) {
      updateSet.banReason = null;
    }
  }
  if (parsed.data.banReason !== undefined) {
    updateSet.banReason = parsed.data.banReason;
  }

  const [updated] = await db
    .update(user)
    .set(updateSet)
    .where(eq(user.id, id))
    .returning({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      banReason: user.banReason,
    });

  if (!updated) {
    return NextResponse.json({ message: "用户不存在" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, user: updated });
}
