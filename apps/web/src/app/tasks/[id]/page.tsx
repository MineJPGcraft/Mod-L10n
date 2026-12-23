import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getEnv } from "@mod-l10n/shared";
import { TaskMonitor } from "@/components/task-monitor";
import { getCurrentUserWithRole } from "@/lib/admin";
import { getTaskOwnershipInfo, getTaskSnapshot } from "@/lib/data";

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
  const canManage = isOwner || isAdmin || (!ownership.userId && env.ALLOW_ANONYMOUS_UPLOAD);
  const ownsGeneratedArtifact = Boolean(
    canManage && ownership.status === "completed" && ownership.artifactId,
  );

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
        initialTask={snapshot}
        canManage={canManage}
        ownsGeneratedArtifact={ownsGeneratedArtifact}
      />
    </div>
  );
}
