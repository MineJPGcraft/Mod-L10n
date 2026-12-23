import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { AdminConsole } from "@/components/admin-console";
import { getCurrentUserWithRole } from "@/lib/admin";

export const metadata: Metadata = {
  title: "管理后台",
};

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const currentUser = await getCurrentUserWithRole();

  if (!currentUser || currentUser.role !== "admin" || currentUser.banned) {
    return (
      <section className="surface-card mx-auto max-w-lg rounded-2xl p-6 text-center sm:p-8">
        <ShieldAlert
          className="mx-auto mb-3 h-11 w-11"
          style={{ color: "var(--warning)" }}
          aria-hidden="true"
        />
        <h1 className="text-xl font-bold sm:text-2xl">需要管理员权限</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          {currentUser
            ? `当前账号（${currentUser.email}）没有管理员权限。`
            : "请先登录管理员账号后访问此页面。"}
        </p>
        <Link href="/" className="btn-primary mt-6 text-sm">
          返回资源广场
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="page-title">管理后台</h1>
        <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
          当前管理员：{currentUser.name}（{currentUser.email}）
        </p>
      </div>
      <AdminConsole />
    </div>
  );
}
