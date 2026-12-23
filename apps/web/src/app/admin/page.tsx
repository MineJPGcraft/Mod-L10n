import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { AdminConsole } from "@/components/admin-console";
import { getCurrentUserWithRole } from "@/lib/admin";

export const metadata: Metadata = {
  title: "管理员控制台",
};

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const currentUser = await getCurrentUserWithRole();

  if (!currentUser || currentUser.role !== "admin" || currentUser.banned) {
    return (
      <section
        className="mx-auto max-w-xl rounded-2xl border p-8 text-center"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-card)",
        }}
      >
        <ShieldAlert
          className="mx-auto mb-3 h-12 w-12"
          style={{ color: "var(--warning)" }}
          aria-hidden="true"
        />
        <h1 className="text-2xl font-bold">需要管理员权限</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          {currentUser
            ? `当前登录账号（${currentUser.email}）不是管理员。请确认该邮箱已配置在服务端 .env 的 ADMIN_EMAILS 中，或由其他管理员在后台授权。`
            : "请先通过右上角 MCJPG 通行证登录管理员账号。"}
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold no-underline"
          style={{
            backgroundColor: "var(--brand)",
            color: "var(--brand-on)",
          }}
        >
          返回资源广场
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-extrabold tracking-tight">管理员控制台</h1>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          当前管理员：{currentUser.name}（{currentUser.email}） · 管理广场成品、后台翻译队列、MC 标准译名库与用户权限
        </p>
      </div>
      <AdminConsole />
    </div>
  );
}
