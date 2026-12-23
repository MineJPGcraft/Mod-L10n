"use client";

import { useId, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  Loader2,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { LOADER_LABELS, type PrepareTaskResponse } from "@mod-l10n/shared";

type Stage =
  | "idle"
  | "hashing"
  | "preparing"
  | "uploading"
  | "uploading_fallback"
  | "confirming"
  | "instant_reuse"
  | "error";

async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function putFileWithProgress(
  targetUrl: string,
  file: File,
  onProgress: (percent: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", targetUrl, true);
    xhr.setRequestHeader("Content-Type", "application/java-archive");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve(xhr.responseText);
      } else {
        let serverMsg = "";
        try {
          const parsed = JSON.parse(xhr.responseText) as { message?: string };
          if (parsed.message) serverMsg = `：${parsed.message}`;
        } catch {
          // Non-JSON error body
        }
        reject(new Error(`上传失败（${xhr.status}${serverMsg}）`));
      }
    };
    xhr.onerror = () => reject(new Error("网络连接中断，上传未能完成"));
    xhr.send(file);
  });
}

export function UploadWorkbench({ maxSizeMb }: { maxSizeMb: number }) {
  const router = useRouter();
  const fileInputId = useId();
  const helpTextId = useId();
  const notesInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [userNotes, setUserNotes] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [uploadPercent, setUploadPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reuseHit, setReuseHit] = useState<
    Extract<PrepareTaskResponse, { outcome: "instant_reuse" }> | null
  >(null);

  const pickFile = (file: File | null) => {
    setErrorMessage(null);
    setReuseHit(null);
    setStage("idle");
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".jar") && !lower.endsWith(".zip")) {
      setErrorMessage("请选择 .jar 或 .zip 格式的模组文件");
      setSelectedFile(null);
      return;
    }
    if (file.size > maxSizeMb * 1024 * 1024) {
      setErrorMessage(`文件过大，单个文件不能超过 ${maxSizeMb} MB`);
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const clearFile = () => {
    pickFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    pickFile(e.target.files?.[0] ?? null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (isBusy) return;
    pickFile(e.dataTransfer.files?.[0] ?? null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMessage("请先选择一个模组文件");
      return;
    }

    setErrorMessage(null);
    setReuseHit(null);

    try {
      setStage("hashing");
      const sha256 = await computeFileSha256(selectedFile);

      setStage("preparing");
      const prepareRes = await fetch("/api/tasks/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: selectedFile.name,
          fileSize: selectedFile.size,
          sha256,
          targetLang: "zh_cn",
          userNotes: userNotes.trim() || undefined,
        }),
      });

      const prepareBody = await prepareRes.json();
      if (!prepareRes.ok) {
        throw new Error(prepareBody.message ?? "创建任务失败，请稍后重试");
      }

      const data = prepareBody as PrepareTaskResponse;

      if (data.outcome === "instant_reuse") {
        setReuseHit(data);
        setStage("instant_reuse");
        return;
      }

      if (data.outcome === "joined_existing") {
        router.push(`/tasks/${data.taskId}`);
        return;
      }

      setStage("uploading");
      setUploadPercent(0);
      let uploadedDirect = false;
      try {
        await putFileWithProgress(data.uploadUrl, selectedFile, setUploadPercent);
        uploadedDirect = true;
      } catch {
        setStage("uploading_fallback");
        setUploadPercent(0);
        await putFileWithProgress(`/api/tasks/${data.taskId}/upload`, selectedFile, setUploadPercent);
      }

      if (uploadedDirect) {
        setStage("confirming");
        const confirmRes = await fetch(`/api/tasks/${data.taskId}/confirm`, {
          method: "POST",
        });
        const confirmBody = await confirmRes.json();
        if (!confirmRes.ok) {
          throw new Error(confirmBody.message ?? "提交任务失败，请稍后重试");
        }
      }

      router.push(`/tasks/${data.taskId}`);
    } catch (err) {
      setStage("error");
      setErrorMessage(err instanceof Error ? err.message : "提交失败，请稍后重试");
    }
  };

  const isBusy =
    stage === "hashing" ||
    stage === "preparing" ||
    stage === "uploading" ||
    stage === "uploading_fallback" ||
    stage === "confirming";

  return (
    <div className="space-y-5">
      <form onSubmit={handleSubmit} className="surface-card rounded-2xl p-5 sm:p-8">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-10 text-center transition-colors sm:px-8 sm:py-14"
          style={{
            borderColor: dragOver ? "var(--brand)" : "var(--border-strong)",
            backgroundColor: dragOver
              ? "color-mix(in oklab, var(--brand) 7%, var(--surface-elevated))"
              : "var(--surface-elevated)",
          }}
        >
          <span
            className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{
              backgroundColor: "color-mix(in oklab, var(--brand) 12%, transparent)",
              color: "var(--brand)",
            }}
          >
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          </span>

          <label
            htmlFor={fileInputId}
            className="cursor-pointer text-base font-bold underline-offset-4 hover:underline"
            style={{ color: "var(--text-primary)" }}
          >
            点击选择文件，或将模组拖拽到这里
          </label>
          <p id={helpTextId} className="mt-1.5 text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
            支持 Fabric / NeoForge / Forge / Quilt（.jar），最大 {maxSizeMb} MB
          </p>

          <input
            ref={fileInputRef}
            id={fileInputId}
            name="modFile"
            type="file"
            accept=".jar,.zip"
            aria-describedby={helpTextId}
            disabled={isBusy}
            onChange={handleFileChange}
            className="mt-5 block max-w-full cursor-pointer text-xs sm:text-sm file:me-3 file:cursor-pointer file:rounded-xl file:border file:border-[var(--border-strong)] file:bg-[var(--surface-card)] file:px-4 file:py-2 file:font-semibold file:text-[var(--text-primary)]"
            style={{ color: "var(--text-muted)" }}
          />
        </div>

        {/* Optional user guidance notes for AI translation */}
        <div className="mt-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={notesInputId}
              className="text-xs font-semibold sm:text-sm"
              style={{ color: "var(--text-secondary)" }}
            >
              补充翻译说明（可选）
            </label>
            <span
              className="text-xs tabular-nums"
              style={{
                color: userNotes.length > 300 ? "var(--danger)" : "var(--text-muted)",
              }}
            >
              {userNotes.length} / 300
            </span>
          </div>
          <textarea
            id={notesInputId}
            name="userNotes"
            rows={3}
            maxLength={300}
            disabled={isBusy}
            value={userNotes}
            onChange={(e) => setUserNotes(e.target.value)}
            placeholder='例如：本模组偏科幻风格，“Flux”译为“通量”，“Core”译为“核心”，物品名尽量简洁。'
            className="field-input w-full resize-y rounded-xl px-3.5 py-2.5 text-sm"
          />
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            可填写模组背景、专有名词译法或翻译风格，用于辅助 AI 更准确地翻译。
          </p>
        </div>

        {selectedFile && (
          <div className="surface-elevated mt-5 flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <FileArchive
                className="h-5 w-5 shrink-0"
                style={{ color: "var(--brand)" }}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{selectedFile.name}</p>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · 目标语言：简体中文
                </p>
              </div>
              {!isBusy && (
                <button
                  type="button"
                  onClick={clearFile}
                  aria-label="移除已选文件"
                  className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]"
                  style={{ color: "var(--text-muted)" }}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="btn-primary w-full shrink-0 text-sm sm:w-auto"
            >
              {isBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {stage === "hashing" && "正在检查文件…"}
                    {stage === "preparing" && "正在准备任务…"}
                    {(stage === "uploading" || stage === "uploading_fallback") &&
                      `正在上传 (${uploadPercent}%)…`}
                    {stage === "confirming" && "正在创建任务…"}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>开始汉化</span>
                </>
              )}
            </button>
          </div>
        )}

        {(stage === "uploading" || stage === "uploading_fallback") && (
          <div className="mt-4 space-y-1.5" role="status" aria-live="polite">
            <div
              className="flex justify-between text-xs font-medium"
              style={{ color: "var(--text-muted)" }}
            >
              <span>正在上传模组文件</span>
              <span className="tabular-nums">{uploadPercent}%</span>
            </div>
            <progress className="l10n-progress" value={uploadPercent} max={100} />
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium"
            style={{
              borderColor: "var(--danger)",
              color: "var(--danger)",
              backgroundColor: "color-mix(in oklab, var(--danger) 7%, transparent)",
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}
      </form>

      {stage === "instant_reuse" && reuseHit && (
        <section
          role="status"
          aria-live="polite"
          className="surface-card rounded-2xl p-5 sm:p-6"
          style={{
            borderColor: "var(--success)",
            backgroundColor: "color-mix(in oklab, var(--success) 6%, var(--surface-card))",
          }}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div
                className="flex items-center gap-1.5 text-sm font-bold"
                style={{ color: "var(--success)" }}
              >
                <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
                <span>已有现成汉化包，可直接下载</span>
              </div>
              <p className="text-base font-bold">
                {reuseHit.modName} v{reuseHit.modVersion}
              </p>
              <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                {LOADER_LABELS[reuseHit.loader]} · MC {reuseHit.mcVersion}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <a
                href={reuseHit.downloadUrl}
                className="btn-primary flex-1 text-sm sm:flex-none"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>下载资源包</span>
              </a>
              <Link
                href={`/artifacts/${reuseHit.artifactId}`}
                className="btn-secondary flex-1 text-sm sm:flex-none"
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                <span>预览词条</span>
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
