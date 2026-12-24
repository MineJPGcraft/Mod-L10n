import type { Metadata, Viewport } from "next";
import { ExternalLink } from "lucide-react";
import { PackBuilderProvider } from "@/components/pack-builder-context";
import { PackBuilderTray } from "@/components/pack-builder-tray";
import { SiteHeader } from "@/components/site-header";
import { getCurrentUserWithRole } from "@/lib/admin";
import { isCasdoorConfigured } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Mod-L10n · MCJPG Minecraft 模组汉化资源广场",
    template: "%s | Mod-L10n · MCJPG",
  },
  description:
    "由 MCJPG 组织提供的 Minecraft 模组自动汉化与资源共享广场。搜索下载社区简体中文资源包，或上传 .jar 自动生成",
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const MCJPG_LINKS = [
  { label: "MCJPG 官网", href: "https://mcjpg.org" },
  { label: "QQ 交流群", href: "https://qm.qq.com/q/bAZle5ABzy" },
  { label: "Discord", href: "https://discord.gg/bapqCcFDMz" },
  { label: "Telegram", href: "https://t.me/mcjpg_guild" },
] as const;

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
            className="mt-16 border-t pt-8 text-xs sm:text-sm"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "color-mix(in oklab, var(--surface-card) 60%, var(--surface-canvas))",
              color: "var(--text-muted)",
              paddingBottom: "max(4.5rem, env(safe-area-inset-bottom, 0px))",
            }}
          >
            <div className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
              <div className="flex flex-col justify-between gap-6 md:flex-row md:items-start">
                {/* MCJPG Organization Intro */}
                <div className="max-w-xl space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <img
                      src="/logo.png"
                      alt="MCJPG Logo"
                      width={36}
                      height={36}
                      className="h-9 w-9 shrink-0 rounded-xl object-contain"
                    />
                    <div>
                      <p className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>
                        MCJPG 服务器交流组织
                      </p>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        致力于 Minecraft 技术交流与服务器宣传的组织
                      </p>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed sm:text-sm">
                    MCJPG 为 Minecraft 玩家与服主提供技术讨论、解决方案共享、服务器宣传与社区互动交流平台。无论你是寻找技术支持、分享经验还是推广服务器，都能在这里找到伙伴与资源。
                  </p>
                </div>

                {/* Community Links */}
                <div className="space-y-2.5 md:text-end">
                  <p className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                    加入社区交流平台
                  </p>
                  <nav aria-label="MCJPG 社区链接" className="flex flex-wrap gap-2 md:justify-end">
                    {MCJPG_LINKS.map((item) => (
                      <a
                        key={item.href}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium no-underline transition-colors hover:border-[var(--brand)] hover:text-[var(--brand)]"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--surface-card)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <span>{item.label}</span>
                        <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
                      </a>
                    ))}
                  </nav>
                </div>
              </div>

              <div
                className="space-y-2 border-t pt-4 text-xs"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
                  <p>Mod-L10n · 由 MCJPG 组织提供服务</p>
                  <p>社区非官方工具，与 Mojang AB / Microsoft 无关</p>
                </div>
                <p className="leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  标准译名参考节选并改编自{" "}
                  <a
                    href="https://zh.minecraft.wiki/w/Minecraft_Wiki:%E8%AF%91%E5%90%8D%E6%A0%87%E5%87%86%E5%8C%96?variant=zh-cn"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-[var(--brand)]"
                  >
                    中文 Minecraft Wiki《译名标准化》
                  </a>
                  （Minecraft Wiki 社区贡献者），依据{" "}
                  <a
                    href="https://creativecommons.org/licenses/by-nc-sa/3.0/deed.zh-hans"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-[var(--brand)]"
                  >
                    CC BY-NC-SA 3.0
                  </a>{" "}
                  协议以非商业、相同方式共享发布。
                </p>
              </div>
            </div>
          </footer>
          <PackBuilderTray />
        </PackBuilderProvider>
      </body>
    </html>
  );
}
