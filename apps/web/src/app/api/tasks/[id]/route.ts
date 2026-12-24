import { NextResponse } from "next/server";
import { and, eq, ne, sql } from "drizzle-orm";
import {
  getDb,
  translationArtifacts,
  translationTasks,
  userDailyQuotaLedger,
} from "@mod-l10n/db";
import {
  ACTIVE_TASK_STATUSES,
  ERROR_CODES,
  getEnv,
  getUsageDateUtc8,
} from "@mod-l10n/shared";
import { getR2Storage } from "@mod-l10n/storage";
import { getCurrentUserWithRole } from "@/lib/admin";
import {
  evaluateArtifactWithdrawEligibility,
  getTaskOwnershipInfo,
  getTaskSnapshot,
} from "@/lib/data";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const [snapshot, ownership, currentUser] = await Promise.all([
      getTaskSnapshot(id),
      getTaskOwnershipInfo(id),
      getCurrentUserWithRole(),
    ]);
    if (!snapshot || !ownership) {
      return NextResponse.json({ message: "任务不存在" }, { status: 404 });
    }

    const isOwner = Boolean(currentUser && ownership.userId && currentUser.id === ownership.userId);
    const isAdmin = Boolean(currentUser && currentUser.role === "admin" && !currentUser.banned);
    const isActive = ACTIVE_TASK_STATUSES.includes(ownership.status);

    // Guests can never inspect a task belonging to a logged-in user
    if (ownership.userId && !currentUser) {
      return NextResponse.json(
        { errorCode: ERROR_CODES.UNAUTHORIZED, message: "请先登录后查看此任务" },
        { status: 401, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
      );
    }

    // Other logged-in users can only view non-owned tasks while active (joined_existing), never with private notes
    if (ownership.userId && !isOwner && !isAdmin) {
      if (!isActive) {
        return NextResponse.json(
          { errorCode: ERROR_CODES.FORBIDDEN, message: "无权查看他人的历史翻译任务" },
          { status: 403, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
        );
      }
      return NextResponse.json(
        { ...snapshot, userNotes: null },
        { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
      );
    }

    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "查询任务失败" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const env = getEnv();
  const currentUser = await getCurrentUserWithRole();
  const { searchParams } = new URL(request.url);
  const wantDeleteArtifact = searchParams.get("deleteArtifact") === "true";

  const db = getDb();
  const [task] = await db
    .select({
      id: translationTasks.id,
      userId: translationTasks.userId,
      status: translationTasks.status,
      mode: translationTasks.mode,
      progressDone: translationTasks.progressDone,
      createdAt: translationTasks.createdAt,
      tmpR2Key: translationTasks.tmpR2Key,
      artifactId: translationTasks.artifactId,
    })
    .from(translationTasks)
    .where(eq(translationTasks.id, id))
    .limit(1);

  if (!task) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  const isOwner = Boolean(currentUser && task.userId && currentUser.id === task.userId);
  const isAdmin = Boolean(currentUser && currentUser.role === "admin" && !currentUser.banned);
  const isAnonymousAllowed = !task.userId && env.ALLOW_ANONYMOUS_UPLOAD;

  if (!isOwner && !isAdmin && !isAnonymousAllowed) {
    return NextResponse.json(
      {
        errorCode: currentUser ? ERROR_CODES.FORBIDDEN : ERROR_CODES.UNAUTHORIZED,
        message: currentUser ? "无权删除他人的翻译记录" : "请先登录后再操作",
      },
      { status: currentUser ? 403 : 401 },
    );
  }

  const storage = getR2Storage();
  let artifactDeleted = false;

  // Optionally withdraw & delete the generated public artifact ONLY when eligible:
  // admin, or original contributor within the short withdrawal window and with no reuse by other users.
  if (wantDeleteArtifact && task.status === "completed" && task.artifactId) {
    const eligibility = await evaluateArtifactWithdrawEligibility({
      artifactId: task.artifactId,
      taskId: task.id,
      userId: currentUser?.id ?? null,
      isAdmin,
    });

    if (!eligibility.canWithdraw) {
      return NextResponse.json(
        {
          errorCode: ERROR_CODES.FORBIDDEN,
          message:
            eligibility.reason ??
            "该成品已归入社区公共库，无法删除；如需清理个人记录请取消勾选删除成品",
        },
        { status: 409 },
      );
    }

    const [artifact] = await db
      .select({
        id: translationArtifacts.id,
        langR2Key: translationArtifacts.langR2Key,
        packR2Key: translationArtifacts.packR2Key,
      })
      .from(translationArtifacts)
      .where(eq(translationArtifacts.id, task.artifactId))
      .limit(1);

    if (artifact) {
      const otherLangRefs = await db
        .select({ id: translationArtifacts.id })
        .from(translationArtifacts)
        .where(
          and(
            eq(translationArtifacts.langR2Key, artifact.langR2Key),
            ne(translationArtifacts.id, artifact.id),
          ),
        )
        .limit(1);

      if (otherLangRefs.length === 0) {
        await storage.deleteObject(artifact.langR2Key).catch(() => {});
      }
      if (artifact.packR2Key) {
        await storage.deleteObject(artifact.packR2Key).catch(() => {});
      }
      await db.delete(translationArtifacts).where(eq(translationArtifacts.id, artifact.id));
      artifactDeleted = true;
    }
  }

  if (task.tmpR2Key) {
    await storage.deleteObject(task.tmpR2Key).catch(() => {});
  }

  // Preserve already-consumed daily quota (translated entries & completed task count) before deleting
  // so users cannot bypass quotas by cancelling and deleting tasks.
  if (
    task.userId &&
    task.mode !== "builtin_extract" &&
    task.status !== "reused_artifact"
  ) {
    const entriesToPreserve = Math.max(0, task.progressDone);
    const completedToPreserve = task.status === "completed" ? 1 : 0;
    if (entriesToPreserve > 0 || completedToPreserve > 0) {
      const usageDate = getUsageDateUtc8(task.createdAt);
      await db
        .insert(userDailyQuotaLedger)
        .values({
          userId: task.userId,
          usageDate,
          deletedCompletedTasks: completedToPreserve,
          deletedTranslatedEntries: entriesToPreserve,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userDailyQuotaLedger.userId, userDailyQuotaLedger.usageDate],
          set: {
            deletedCompletedTasks: sql`${userDailyQuotaLedger.deletedCompletedTasks} + ${completedToPreserve}`,
            deletedTranslatedEntries: sql`${userDailyQuotaLedger.deletedTranslatedEntries} + ${entriesToPreserve}`,
            updatedAt: new Date(),
          },
        })
        .catch(() => {
          // Gracefully degrade if db-init migration has not yet created user_daily_quota_ledger
        });
    }
  }

  await db.delete(translationTasks).where(eq(translationTasks.id, id));

  return NextResponse.json({
    ok: true,
    deletedId: id,
    artifactDeleted,
  });
}
