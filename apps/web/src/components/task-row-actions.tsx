"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Trash2, XCircle } from "lucide-react";
import type { PackMergeItem } from "@mod-l10n/shared";
import { PackSelectButton } from "./pack-select-button";

interface TaskRowActionsProps {
  taskId: string;
  title: string;
  isActive: boolean;
  canManage: boolean;
  canWithdrawArtifact: boolean;
  withdrawRemainingMinutes?: number | null;
  withdrawBlockedReason?: string | null;
  withdrawAdminWarning?: string | null;
  mergeItem: PackMergeItem | null;
}

export function TaskRowActions({
  taskId,
  title,
  isActive,
  canManage,
  canWithdrawArtifact,
  withdrawRemainingMinutes = null,
  withdrawBlockedReason = null,
  withdrawAdminWarning = null,
  mergeItem,
}: TaskRowActionsProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogTitleId = useId();

  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Default unchecked: preserve public community artifacts unless user explicitly withdraws
  const [deleteArtifact, setDeleteArtifact] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}/cancel`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? "取消失败");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "取消失败");
    } finally {
      setCancelling(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      const qs = canWithdrawArtifact && deleteArtifact ? "?deleteArtifact=true" : "";
      const res = await fetch(`/api/tasks/${taskId}${qs}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? "删除失败");
      }
      dialogRef.current?.close();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
      dialogRef.current?.close();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        {mergeItem && <PackSelectButton item={mergeItem} compact />}

        {canManage && isActive && (
          <button
            type="button"
            disabled={cancelling}
            onClick={handleCancel}
            className="btn-secondary min-h-9 px-3 py-1 text-xs"
            style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
          >
            {cancelling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{cancelling ? "取消中…" : "取消"}</span>
          </button>
        )}

        {canManage && (
          <button
            type="button"
            disabled={deleting}
            onClick={() => dialogRef.current?.showModal()}
            aria-label={`删除 ${title}`}
            className="btn-secondary min-h-9 px-2.5 py-1 text-xs"
            style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>删除</span>
          </button>
        )}

        <Link href={`/tasks/${taskId}`} className="btn-secondary min-h-9 px-3 py-1 text-xs">
          <span>详情</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <dialog ref={dialogRef} aria-labelledby={dialogTitleId} className="modal-dialog">
        <div className="space-y-4 p-6">
          <h1 id={dialogTitleId} className="text-lg font-bold">
            删除这条翻译记录？
          </h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            将删除「{title}」的个人任务记录{isActive ? "并立即中止正在进行的翻译" : ""}。
          </p>

          {canWithdrawArtifact ? (
            <label
              className="surface-elevated flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm"
              style={
                withdrawAdminWarning
                  ? {
                      borderColor: "var(--danger)",
                      backgroundColor: "color-mix(in oklab, var(--danger) 7%, var(--surface-card))",
                    }
                  : undefined
              }
            >
              <input
                type="checkbox"
                checked={deleteArtifact}
                onChange={(e) => setDeleteArtifact(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="space-y-1">
                <span className="block font-medium">同时撤回并删除本次生成的汉化成品</span>
                {withdrawAdminWarning ? (
                  <span
                    className="block text-xs font-semibold leading-relaxed"
                    style={{ color: "var(--danger)" }}
                  >
                    {withdrawAdminWarning}
                  </span>
                ) : (
                  <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                    {withdrawRemainingMinutes !== null
                      ? `撤回期剩余约 ${withdrawRemainingMinutes} 分钟（无人复用时可撤回）；勾选后将从资源广场移除。`
                      : "勾选后将从资源广场移除该汉化包。"}
                  </span>
                )}
              </span>
            </label>
          ) : withdrawBlockedReason ? (
            <p
              className="surface-elevated rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
              style={{ color: "var(--text-muted)" }}
            >
              {withdrawBlockedReason}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => dialogRef.current?.close()}
              className="btn-secondary text-sm"
            >
              保留
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleDelete}
              className="btn-primary text-sm"
              style={{ backgroundColor: "var(--danger)", color: "#ffffff" }}
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{deleting ? "正在删除…" : "确认删除"}</span>
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
