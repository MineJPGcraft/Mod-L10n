"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Box, ListChecks, LogIn, LogOut, Menu, Shield, Sparkles, Upload } from "lucide-react";
import { authClient, signInWithMcjpg } from "@/lib/auth-client";
import { ThemeToggle } from "./theme-toggle";

interface SiteHeaderProps {
  user: {
    name: string;
    email: string;
    image: string | null;
    role: "user" | "admin";
  } | null;
  casdoorEnabled: boolean;
}

const BASE_NAV_ITEMS = [
  { href: "/", label: "资源广场", icon: Sparkles },
  { href: "/upload", label: "上传汉化", icon: Upload },
  { href: "/tasks", label: "我的任务", icon: ListChecks },
] as const;

export function SiteHeader({ user, casdoorEnabled }: SiteHeaderProps) {
  const pathname = usePathname();
  const navItems =
    user?.role === "admin"
      ? [...BASE_NAV_ITEMS, { href: "/admin", label: "管理后台", icon: Shield } as const]
      : [...BASE_NAV_ITEMS];

  const isCurrent = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  const handleSignIn = async () => {
    await signInWithMcjpg(pathname || "/upload");
  };

  const handleSignOut = async () => {
    await authClient.signOut();
    window.location.reload();
  };

  return (
    <header className="site-header">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight no-underline"
          style={{ color: "var(--text-primary)" }}
        >
          <span
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "var(--brand)",
              color: "var(--brand-on)",
            }}
          >
            <Box className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>Mod-L10n</span>
        </Link>

        <nav aria-label="主导航" className="flex items-center gap-2">
          {/* Desktop inline nav */}
          <ul className="hidden items-center gap-1 md:flex" role="list">
            {navItems.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="nav-link"
                  aria-current={isCurrent(href) ? "page" : undefined}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>

          {/* Mobile native popover menu */}
          <button
            type="button"
            className="menu-trigger-mobile inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium md:hidden"
            popoverTarget="mobile-site-menu"
            popoverTargetAction="toggle"
            aria-controls="mobile-site-menu"
            style={{
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--surface-elevated)",
              color: "var(--text-primary)",
            }}
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
            <span>菜单</span>
          </button>

          <ul
            id="mobile-site-menu"
            className="site-menu space-y-1 md:hidden"
            popover="auto"
            role="list"
          >
            {navItems.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="nav-link w-full"
                  aria-current={isCurrent(href) ? "page" : undefined}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-2 ps-2">
            <ThemeToggle />

            {user ? (
              <div className="flex items-center gap-2">
                <span
                  className="hidden max-w-36 truncate text-sm font-medium sm:inline"
                  style={{ color: "var(--text-primary)" }}
                >
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-card)",
                    color: "var(--text-primary)",
                  }}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">退出</span>
                </button>
              </div>
            ) : casdoorEnabled ? (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold"
                style={{
                  backgroundColor: "var(--brand)",
                  color: "var(--brand-on)",
                }}
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>MCJPG 通行证登录</span>
              </button>
            ) : (
              <span
                className="hidden rounded-md border px-2.5 py-1 text-xs sm:inline"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                未配置 Casdoor
              </span>
            )}
          </div>
        </nav>
      </div>
    </header>
  );
}
