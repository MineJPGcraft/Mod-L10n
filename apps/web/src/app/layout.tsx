import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { getCurrentUserWithRole } from "@/lib/admin";
import { isCasdoorConfigured } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Mod-L10n · Minecraft 模组自动汉化与资源广场",
    template: "%s | Mod-L10n",
  },
  description:
    "上传 Minecraft 模组 .jar 文件，自动抽取语言文件并结合 MC 标准译名词库由 AI 汉化，一键生成可直接加载的简体中文资源包，并共享至公开资源广场。",
};

const COLOR_SCHEME_INIT_SCRIPT = `try{var m=document.querySelector('meta[name="color-scheme"]');if(m){m.content=localStorage.getItem("color-scheme")??"light dark";}}catch(e){}`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const currentUser = await getCurrentUserWithRole();
  const casdoorEnabled = isCasdoorConfigured();

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <a href="#main-content" className="skip-link visually-hidden">
          跳至主内容
        </a>
        <SiteHeader
          user={
            currentUser
              ? {
                  name: currentUser.name,
                  email: currentUser.email,
                  image: currentUser.image ?? null,
                  role: currentUser.role,
                }
              : null
          }
          casdoorEnabled={casdoorEnabled}
        />
        <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
          {children}
        </main>
        <footer
          className="mt-16 border-t py-6 text-sm"
          style={{
            borderColor: "var(--border-subtle)",
            color: "var(--text-muted)",
          }}
        >
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 sm:flex-row sm:items-center sm:px-6">
            <p>Mod-L10n · Minecraft 模组 AI 自动汉化平台（非官方社区工具，与 Mojang 无关）</p>
            <p>参考 Minecraft 官方及社区标准译名词库 · 支持 Fabric / NeoForge / Forge</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
