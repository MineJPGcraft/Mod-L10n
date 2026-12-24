import type { Metadata } from "next";
import Link from "next/link";
import { Ban, Gauge, Lock } from "lucide-react";
import { getEnv } from "@mod-l10n/shared";
import { QuotaPanel } from "@/components/quota-panel";
import { SignInButton } from "@/components/sign-in-button";
import { UploadWorkbench } from "@/components/upload-workbench";
import { getCurrentUserWithRole } from "@/lib/admin";
import { isCasdoorConfigured } from "@/lib/auth";
import { getUserQuotaUsage } from "@/lib/quota";

export const metadata: Metadata = {
  title: "上传模组",
};

export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const env = getEnv();
  const currentUser = await getCurrentUserWithRole().catch(() => null);
  const casdoorEnabled = isCasdoorConfigured();

  // Hide submission UI for guests when anonymous upload is disabled and guide them to sign in
  if (!currentUser && !env.ALLOW_ANONYMOUS_UPLOAD) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-2">
          <h1 className="page-title">上传模组</h1>
          <p className="text-sm sm:text-base" style={{ color: "var(--text-muted)" }}>
            上传本地{" "}
            <code
              className="rounded px-1.5 py-0.5 font-mono text-xs sm:text-sm"
              style={{ backgroundColor: "var(--surface-elevated)", color: "var(--text-primary)" }}
            >
              .jar
            </code>{" "}
            模组文件，自动提取语言文件并生成简体中文资源包。
          </p>
        </div>

        <section className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center sm:px-8 sm:py-14">
          <span
            className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
              color: "var(--brand)",
            }}
          >
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>

          <h2 className="text-lg font-bold sm:text-xl">请先登录后提交汉化任务</h2>
          <p className="mt-2 max-w-md text-sm" style={{ color: "var(--text-muted)" }}>
            使用 MCJPG 通行证登录后即可上传模组、实时查看翻译进度并管理个人任务与汉化成品。
          </p>

          <div
            className="surface-elevated mt-5 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl px-4 py-2.5 text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            <span className="inline-flex items-center gap-1 font-semibold">
              <Gauge className="h-3.5 w-3.5" style={{ color: "var(--brand)" }} aria-hidden="true" />
              <span>登录后每日额度：</span>
            </span>
            <span>词条 {env.USER_DAILY_ENTRY_LIMIT.toLocaleString()} 条</span>
            <span aria-hidden="true">·</span>
            <span>任务 {env.USER_DAILY_TASK_LIMIT} 次</span>
            <span aria-hidden="true">·</span>
            <span>同时并发 {env.USER_MAX_CONCURRENT_TASKS} 个</span>
          </div>

          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            {casdoorEnabled ? (
              <SignInButton callbackURL="/upload" />
            ) : (
              <p className="text-xs font-medium" style={{ color: "var(--warning)" }}>
                当前站点尚未配置登录服务，请联系管理员开启登录或匿名上传。
              </p>
            )}
            <Link href="/" className="btn-secondary text-sm">
              浏览资源广场
            </Link>
          </div>
        </section>
      </div>
    );
  }

  if (currentUser?.banned) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-2">
          <h1 className="page-title">上传模组</h1>
        </div>
        <section
          role="alert"
          className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center"
          style={{
            borderColor: "color-mix(in oklab, var(--danger) 45%, var(--border-subtle))",
          }}
        >
          <span
            className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: "color-mix(in oklab, var(--danger) 12%, transparent)",
              color: "var(--danger)",
            }}
          >
            <Ban className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="text-lg font-bold">当前账号暂无法提交翻译任务</h2>
          <p className="mt-2 max-w-md text-sm" style={{ color: "var(--text-muted)" }}>
            {currentUser.banReason
              ? `限制原因：${currentUser.banReason}`
              : "你的账号已被管理员限制提交任务，如有疑问请联系社区管理员。"}
          </p>
          <Link href="/" className="btn-secondary mt-6 text-sm">
            返回资源广场
          </Link>
        </section>
      </div>
    );
  }

  const quota = currentUser
    ? await getUserQuotaUsage(currentUser.id).catch(() => null)
    : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 className="page-title">上传模组</h1>
        <p className="text-sm sm:text-base" style={{ color: "var(--text-muted)" }}>
          选择本地{" "}
          <code
            className="rounded px-1.5 py-0.5 font-mono text-xs sm:text-sm"
            style={{ backgroundColor: "var(--surface-elevated)", color: "var(--text-primary)" }}
          >
            .jar
          </code>{" "}
          模组文件，系统将自动校验并提取语言文件，生成简体中文资源包。
        </p>
      </div>

      {quota && <QuotaPanel quota={quota} />}

      <UploadWorkbench maxSizeMb={env.MAX_UPLOAD_SIZE_MB} />
    </div>
  );
}
