import type { Metadata } from "next";
import { getEnv } from "@mod-l10n/shared";
import { UploadWorkbench } from "@/components/upload-workbench";

export const metadata: Metadata = {
  title: "上传模组",
};

export default function UploadPage() {
  const env = getEnv();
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
          模组文件，系统将自动提取语言文件并生成简体中文资源包。
        </p>
      </div>
      <UploadWorkbench maxSizeMb={env.MAX_UPLOAD_SIZE_MB} />
    </div>
  );
}
