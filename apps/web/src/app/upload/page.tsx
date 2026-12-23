import type { Metadata } from "next";
import { getEnv } from "@mod-l10n/shared";
import { UploadWorkbench } from "@/components/upload-workbench";

export const metadata: Metadata = {
  title: "上传模组自动汉化",
};

export default function UploadPage() {
  const env = getEnv();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight">上传模组自动汉化</h1>
        <p className="text-base" style={{ color: "var(--text-muted)" }}>
          选择本地 Minecraft 模组 <code className="font-mono">.jar</code> 文件。系统将先在浏览器计算
          SHA-256 查重，若已有成品可秒级下载；新模组则直传至 R2 并进入后台 AI 异步翻译队列。
        </p>
      </div>
      <UploadWorkbench maxSizeMb={env.MAX_UPLOAD_SIZE_MB} />
    </div>
  );
}
