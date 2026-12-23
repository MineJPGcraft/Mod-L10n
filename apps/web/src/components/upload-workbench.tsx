"use client";

import { useId, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  FileArchive,
  Loader2,
  ShieldCheck,
  Sparkles,
  UploadCloud,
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
          // Non-JSON response (e.g. R2 XML error)
        }
        reject(new Error(`上传失败（HTTP ${xhr.status}${serverMsg}）`));
      }
    };
    xhr.onerror = () => reject(new Error("网络或 CORS 错误：直传目标地址不可达"));
    xhr.send(file);
  });
}

export function UploadWorkbench({ maxSizeMb }: { maxSizeMb: number }) {
  const router = useRouter();
  const fileInputId = useId();
  const helpTextId = useId();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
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
      setErrorMessage("仅支持 Minecraft 模组 .jar 或 .zip 文件");
      setSelectedFile(null);
      return;
    }
    if (file.size > maxSizeMb * 1024 * 1024) {
      setErrorMessage(`文件超过大小上限（最大 ${maxSizeMb} MB）`);
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    pickFile(e.target.files?.[0] ?? null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    pickFile(e.dataTransfer.files?.[0] ?? null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMessage("请先选择一个 .jar 模组文件");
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
        }),
      });

      const prepareBody = await prepareRes.json();
      if (!prepareRes.ok) {
        throw new Error(prepareBody.message ?? "创建翻译任务失败");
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
      let uploadedViaDirectR2 = false;
      try {
        await putFileWithProgress(data.uploadUrl, selectedFile, setUploadPercent);
        uploadedViaDirectR2 = true;
      } catch {
        // Automatic same-origin proxy fallback when R2 direct PUT fails (CORS / network / proxy)
        setStage("uploading_fallback");
        setUploadPercent(0);
        await putFileWithProgress(`/api/tasks/${data.taskId}/upload`, selectedFile, setUploadPercent);
      }

      if (uploadedViaDirectR2) {
        setStage("confirming");
        const confirmRes = await fetch(`/api/tasks/${data.taskId}/confirm`, {
          method: "POST",
        });
        const confirmBody = await confirmRes.json();
        if (!confirmRes.ok) {
          throw new Error(confirmBody.message ?? "确认上传并入队失败");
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
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border p-6 shadow-sm sm:p-8"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-card)",
        }}
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors sm:p-12"
          style={{
            borderColor: dragOver ? "var(--brand)" : "var(--border-subtle)",
            backgroundColor: dragOver
              ? "color-mix(in srgb, var(--brand) 8%, transparent)"
              : "var(--surface-elevated)",
          }}
        >
          <UploadCloud
            className="mb-4 h-12 w-12"
            style={{ color: "var(--brand)" }}
            aria-hidden="true"
          />

          <label
            htmlFor={fileInputId}
            className="cursor-pointer text-base font-semibold underline-offset-4 hover:underline"
            style={{ color: "var(--text-primary)" }}
          >
            点击选择 Minecraft 模组文件，或将 .jar 拖拽至此
          </label>
          <p id={helpTextId} className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
            支持 Fabric / NeoForge / Forge / Quilt · 单个文件最大 {maxSizeMb} MB · 上传前浏览器本地计算 SHA-256 秒传查重
          </p>

          <input
            id={fileInputId}
            name="modFile"
            type="file"
            accept=".jar,.zip"
            aria-describedby={helpTextId}
            disabled={isBusy}
            onChange={handleFileChange}
            className="mt-4 block max-w-full cursor-pointer text-sm file:me-3 file:rounded-lg file:border-0 file:px-4 file:py-2 file:font-semibold"
            style={{ color: "var(--text-muted)" }}
          />
        </div>

        {selectedFile && (
          <div
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--surface-elevated)",
            }}
          >
            <div className="flex items-center gap-3">
              <FileArchive className="h-5 w-5 shrink-0" style={{ color: "var(--brand)" }} aria-hidden="true" />
              <div>
                <p className="font-medium" style={{ color: "var(--text-primary)" }}>
                  {selectedFile.name}
                </p>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · 目标语言：简体中文 (zh_cn)
                </p>
              </div>
            </div>
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-5 font-semibold transition-opacity disabled:opacity-60"
              style={{
                backgroundColor: "var(--brand)",
                color: "var(--brand-on)",
              }}
            >
              {isBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {stage === "hashing" && "正在计算 SHA-256 查重…"}
                    {stage === "preparing" && "校验配额与秒传…"}
                    {stage === "uploading" && `正在直传 R2 (${uploadPercent}%)…`}
                    {stage === "uploading_fallback" && `直传受限，正通过服务端中转上传 (${uploadPercent}%)…`}
                    {stage === "confirming" && "正在派发解析任务…"}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>开始自动汉化</span>
                </>
              )}
            </button>
          </div>
        )}

        {(stage === "uploading" || stage === "uploading_fallback") && (
          <div className="mt-4 space-y-1.5" role="status" aria-live="polite">
            <div className="flex justify-between text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              <span>
                {stage === "uploading"
                  ? "通过预签名 URL 直传至对象存储"
                  : "已自动切换至服务端同源中转上传并入队"}
              </span>
              <span>{uploadPercent}%</span>
            </div>
            <progress className="l10n-progress" value={uploadPercent} max={100} />
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border px-4 py-3 text-sm font-medium"
            style={{
              borderColor: "var(--danger)",
              color: "var(--danger)",
              backgroundColor: "color-mix(in srgb, var(--danger) 8%, transparent)",
            }}
          >
            {errorMessage}
          </div>
        )}
      </form>

      {stage === "instant_reuse" && reuseHit && (
        <section
          role="status"
          aria-live="polite"
          className="rounded-2xl border p-6"
          style={{
            borderColor: "var(--brand)",
            backgroundColor: "color-mix(in srgb, var(--brand) 8%, var(--surface-card))",
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-bold" style={{ color: "var(--brand)" }}>
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <span>命中 SHA-256 缓存秒传！无需等待重新翻译</span>
              </div>
              <p className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                {reuseHit.modName} v{reuseHit.modVersion}
              </p>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                加载器：{LOADER_LABELS[reuseHit.loader]} · Minecraft {reuseHit.mcVersion}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <a
                href={reuseHit.downloadUrl}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold no-underline"
                style={{
                  backgroundColor: "var(--brand)",
                  color: "var(--brand-on)",
                }}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>立即下载资源包 (.zip)</span>
              </a>
              <Link
                href={`/artifacts/${reuseHit.artifactId}`}
                className="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold no-underline"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-card)",
                  color: "var(--text-primary)",
                }}
              >
                查看词条对照
              </Link>
            </div>
          </div>
        </section>
      )}

      <div
        className="grid gap-4 rounded-2xl border p-5 text-sm sm:grid-cols-3"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-card)",
        }}
      >
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
            两层智能去重
          </p>
          <p style={{ color: "var(--text-muted)" }}>
            上传前校验文件 SHA-256 实现秒传；解包后按 Loader + ModID + 版本二次查重，拒绝浪费算力。
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-semibold">占位符与标准译名守护</p>
          <p style={{ color: "var(--text-muted)" }}>
            内置 MC 原版/模组标准术语混合检索，逐条校验 %s、§颜色码与 JSON Key 完整无损。
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-semibold">即拖即用动态资源包</p>
          <p style={{ color: "var(--text-muted)" }}>
            自动识别 MC 1.21.9+ / 26.x 的 min_format/max_format 与旧版 pack_format / .lang 格式。
          </p>
        </div>
      </div>
    </div>
  );
}
