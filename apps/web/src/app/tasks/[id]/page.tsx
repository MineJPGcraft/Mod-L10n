import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, ShieldAlert } from "lucide-react";
import { ACTIVE_TASK_STATUSES, getEnv } from "@mod-l10n/shared";
import { SignInButton } from "@/components/sign-in-button";
import { TaskMonitor } from "@/components/task-monitor";
import { getCurrentUserWithRole } from "@/lib/admin";
import { isCasdoorConfigured } from "@/lib/auth";
import {
  evaluateArtifactWithdrawEligibility,
  getTaskOwnershipInfo,
  getTaskSnapshot,
} from "@/lib/data";

export const metadata: Metadata = {
  title: "任务进度",
};

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [snapshot, ownership, currentUser] = await Promise.all([
    getTaskSnapshot(id).catch(() => null),
    getTaskOwnershipInfo(id).catch(() => null),
    getCurrentUserWithRole().catch(() => null),
  ]);

  if (!snapshot || !ownership) {
    notFound();
  }

  const env = getEnv();
  const isOwner = Boolean(currentUser && ownership.userId && currentUser.id === ownership.userId);
  const isAdmin = Boolean(currentUser && currentUser.role === "admin" && !currentUser.banned);
  const isActive = ACTIVE_TASK_STATUSES.includes(ownership.status);

  // Guests cannot view tasks owned by logged-in users
  if (ownership.userId && !currentUser) {
    return (
      <section className="surface-card mx-auto max-w-lg rounded-2xl p-6 text-center sm:p-8">
        <Lock
          className="mx-auto mb-3 h-10 w-10"
          style={{ color: "var(--brand)" }}
          aria-hidden="true"
        />
        <h1 className="text-xl font-bold">请先登录查看此任务</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          该翻译任务属于已登录用户，请登录后查看进度。
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          {isCasdoorConfigured() && <SignInButton callbackURL={`/tasks/${id}`} />}
          <Link href="/" className="btn-secondary text-sm">
            返回资源广场
          </Link>
        </div>
      </section>
    );
  }

  // Non-owners cannot view another user's completed/failed/cancelled task
  if (ownership.userId && !isOwner && !isAdmin && !isActive) {
    return (
      <section className="surface-card mx-auto max-w-lg rounded-2xl p-6 text-center sm:p-8">
        <ShieldAlert
          className="mx-auto mb-3 h-10 w-10"
          style={{ color: "var(--warning)" }}
          aria-hidden="true"
        />
        <h1 className="text-xl font-bold">无权查看此任务</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          仅任务提交者本人或管理员可查看该历史任务记录。
        </p>
        <Link href="/tasks" className="btn-primary mt-6 text-sm">
          返回我的任务
        </Link>
      </section>
    );
  }

  const canManage = isOwner || isAdmin || (!ownership.userId && env.ALLOW_ANONYMOUS_UPLOAD);
  const withdrawEligibility =
    canManage && ownership.status === "completed" && ownership.artifactId
      ? await evaluateArtifactWithdrawEligibility({
          artifactId: ownership.artifactId,
          taskId: id,
          userId: currentUser?.id ?? null,
          isAdmin,
        }).catch(() => ({
          canWithdraw: false,
          remainingMinutes: null,
          reason: "成品已归入社区公共库，仅可删除你的个人任务记录",
          adminWarning: null,
        }))
      : null;
  const safeSnapshot =
    ownership.userId && !isOwner && !isAdmin ? { ...snapshot, userNotes: null } : snapshot;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link
        href="/tasks"
        className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium no-underline hover:underline"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>返回我的任务</span>
      </Link>
      <TaskMonitor
        initialTask={safeSnapshot}
        canManage={canManage}
        canWithdrawArtifact={Boolean(withdrawEligibility?.canWithdraw)}
        withdrawRemainingMinutes={withdrawEligibility?.remainingMinutes ?? null}
        withdrawBlockedReason={
          withdrawEligibility && !withdrawEligibility.canWithdraw
            ? withdrawEligibility.reason
            : null
        }
        withdrawAdminWarning={withdrawEligibility?.adminWarning ?? null}
      />
    </div>
  );
}
