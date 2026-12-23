import { NextResponse } from "next/server";
import { inArray, sql } from "drizzle-orm";
import {
  getDb,
  glossaryTerms,
  translationArtifacts,
  translationTasks,
  user,
} from "@mod-l10n/db";
import { ACTIVE_TASK_STATUSES, QUEUE_NAMES } from "@mod-l10n/shared";
import { requireAdmin } from "@/lib/admin";
import { getBossProducer } from "@/lib/boss";

export async function GET() {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const db = getDb();

  const [artifactStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      publicCount: sql<number>`count(*) filter (where ${translationArtifacts.isPublic} = true)::int`,
      hiddenCount: sql<number>`count(*) filter (where ${translationArtifacts.isPublic} = false)::int`,
      totalEntries: sql<number>`coalesce(sum(${translationArtifacts.entryCount}), 0)::int`,
      totalDownloads: sql<number>`coalesce(sum(${translationArtifacts.downloadCount}), 0)::int`,
    })
    .from(translationArtifacts);

  const [taskStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${inArray(translationTasks.status, [...ACTIVE_TASK_STATUSES])})::int`,
      completed: sql<number>`count(*) filter (where ${translationTasks.status} = 'completed')::int`,
      reused: sql<number>`count(*) filter (where ${translationTasks.status} = 'reused_artifact')::int`,
      failed: sql<number>`count(*) filter (where ${translationTasks.status} = 'failed')::int`,
      totalTokens: sql<number>`coalesce(sum(${translationTasks.tokenUsed}), 0)::bigint`,
    })
    .from(translationTasks);

  const [glossaryStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
    })
    .from(glossaryTerms);

  const [userStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      admins: sql<number>`count(*) filter (where ${user.role} = 'admin')::int`,
      banned: sql<number>`count(*) filter (where ${user.banned} = true)::int`,
    })
    .from(user);

  return NextResponse.json({
    artifacts: artifactStats ?? {
      total: 0,
      publicCount: 0,
      hiddenCount: 0,
      totalEntries: 0,
      totalDownloads: 0,
    },
    tasks: {
      total: taskStats?.total ?? 0,
      active: taskStats?.active ?? 0,
      completed: taskStats?.completed ?? 0,
      reused: taskStats?.reused ?? 0,
      failed: taskStats?.failed ?? 0,
      totalTokens: Number(taskStats?.totalTokens ?? 0),
    },
    glossary: glossaryStats ?? { total: 0 },
    users: userStats ?? { total: 0, admins: 0, banned: 0 },
  });
}

/**
 * Triggers an immediate `system.cleanup` job on demand.
 */
export async function POST() {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const boss = await getBossProducer();
  const jobId = await boss.send(QUEUE_NAMES.SYSTEM_CLEANUP, {
    triggeredBy: authCheck.admin.email,
  });

  return NextResponse.json({
    ok: true,
    jobId,
    message: "已派发定时清理巡检任务到 Worker 队列",
  });
}
