import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, user } from "@mod-l10n/db";
import { ERROR_CODES, getEnv } from "@mod-l10n/shared";
import { getServerSession } from "./auth";

export interface AdminUserContext {
  id: string;
  name: string;
  email: string;
  role: "admin";
}

export function parseAdminEmails(): Set<string> {
  const raw = getEnv().ADMIN_EMAILS;
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Resolves the current signed-in user along with their DB role & ban status.
 * Automatically promotes users whose email is listed in `ADMIN_EMAILS`.
 */
export async function getCurrentUserWithRole(): Promise<{
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: "user" | "admin";
  banned: boolean;
  banReason: string | null;
} | null> {
  const session = await getServerSession();
  if (!session?.user) return null;

  try {
    const db = getDb();
    const [dbUser] = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        banned: user.banned,
        banReason: user.banReason,
      })
      .from(user)
      .where(eq(user.id, session.user.id))
      .limit(1);

    if (!dbUser) return null;

    const bootstrapAdmins = parseAdminEmails();
    const isBootstrapAdmin = bootstrapAdmins.has(dbUser.email.toLowerCase());

    if (isBootstrapAdmin && dbUser.role !== "admin") {
      await db
        .update(user)
        .set({ role: "admin", updatedAt: new Date() })
        .where(eq(user.id, dbUser.id));
      return {
        ...dbUser,
        role: "admin",
      };
    }

    return {
      ...dbUser,
      role: dbUser.role === "admin" ? "admin" : "user",
    };
  } catch {
    return null;
  }
}

/**
 * Guard helper for all `/api/admin/**` Route Handlers.
 * Returns either `{ admin }` or `{ error: NextResponse }` (401/403).
 */
export async function requireAdmin(): Promise<
  { admin: AdminUserContext; error?: never } | { admin?: never; error: NextResponse }
> {
  const current = await getCurrentUserWithRole();
  if (!current) {
    return {
      error: NextResponse.json(
        { errorCode: ERROR_CODES.UNAUTHORIZED, message: "请先登录管理员账号" },
        { status: 401 },
      ),
    };
  }

  if (current.banned || current.role !== "admin") {
    return {
      error: NextResponse.json(
        { errorCode: ERROR_CODES.FORBIDDEN, message: "当前账号没有管理员权限" },
        { status: 403 },
      ),
    };
  }

  return {
    admin: {
      id: current.id,
      name: current.name,
      email: current.email,
      role: "admin",
    },
  };
}
