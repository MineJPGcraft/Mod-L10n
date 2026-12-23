import type { Metadata, Viewport } from "next";
import { PackBuilderProvider } from "@/components/pack-builder-context";
import { PackBuilderTray } from "@/components/pack-builder-tray";
import { SiteHeader } from "@/components/site-header";
import { getCurrentUserWithRole } from "@/lib/admin";
import { isCasdoorConfigured } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Mod-L10n · Minecraft 模组汉化资源广场",
    template: "%s | Mod-L10n",
  },
  description:
    "搜索并下载社区 Minecraft 模组简体中文汉化资源包，或上传 .jar 文件自动生成可直接启用的汉化包。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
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
        <PackBuilderProvider>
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
          <main
            id="main-content"
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
            style={{
              paddingInlineStart: "max(1rem, env(safe-area-inset-left, 0px))",
              paddingInlineEnd: "max(1rem, env(safe-area-inset-right, 0px))",
            }}
          >
            {children}
          </main>
          <footer
            className="mt-14 border-t py-6 text-xs sm:text-sm"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
              paddingBottom: "max(4.5rem, env(safe-area-inset-bottom, 0px))",
            }}
          >
            <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 sm:flex-row sm:items-center sm:px-6">
              <p>Mod-L10n · Minecraft 模组汉化资源广场</p>
              <p>社区非官方工具，与 Mojang AB 无关</p>
            </div>
          </footer>
          <PackBuilderTray />
        </PackBuilderProvider>
      </body>
    </html>
  );
}
