"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Compass,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Shield,
  Upload,
  X,
} from "lucide-react";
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
  { href: "/", label: "资源广场", icon: Compass },
  { href: "/upload", label: "上传模组", icon: Upload },
  { href: "/tasks", label: "我的任务", icon: ListChecks },
] as const;

export function SiteHeader({ user, casdoorEnabled }: SiteHeaderProps) {
  const pathname = usePathname();
  const headerRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navItems =
    user?.role === "admin"
      ? [...BASE_NAV_ITEMS, { href: "/admin", label: "管理后台", icon: Shield } as const]
      : [...BASE_NAV_ITEMS];

  const isCurrent = (href: string) =>
    href === "/"
      ? pathname === "/" || pathname.startsWith("/mods/") || pathname.startsWith("/artifacts/")
      : pathname.startsWith(href);

  // Fallback for scroll-down header auto-hide where scroll-state container queries aren't supported
  useEffect(() => {
    if (typeof window === "undefined" || typeof CSS === "undefined") return;
    if (CSS.supports("container-type", "scroll-state")) return;

    const bar = headerRef.current;
    if (!bar) return;
    let lastY = window.scrollY;

    const onScroll = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.max(0, Math.min(window.scrollY, Math.max(0, maxScroll)));
      if (y === lastY) return;
      bar.classList.toggle("is-hidden", y > lastY && y > bar.offsetHeight);
      lastY = y;
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const openDrawer = useCallback(async () => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller || drawer.open) return;

    drawer.showModal();

    if (!CSS.supports("scroll-initial-target", "nearest")) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: "instant" });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }

    scroller.scrollTo({ left: 0, behavior: "auto" });
  }, []);

  const closeDrawer = useCallback(() => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller || !drawer.open) return;
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
  }, []);

  // Sync drawer open/closed state via IntersectionObserver + backdrop scroll fallback
  useEffect(() => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!drawer || !scroller || !sheet) return;

    const visibleThreshold = 1 / Math.max(window.innerWidth, 320);

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        if (entry.intersectionRatio < visibleThreshold && drawer.open) {
          drawer.close();
          setDrawerOpen(false);
        } else if (entry.intersectionRatio >= 0.99) {
          setDrawerOpen(true);
        }
      },
      { root: drawer, threshold: [visibleThreshold, 1] },
    );
    observer.observe(sheet);

    let removeScrollFallback: (() => void) | undefined;
    if (!CSS.supports("animation-timeline: scroll()")) {
      const onScroll = () => {
        const w = sheet.offsetWidth || 1;
        const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / w));
        drawer.style.setProperty("--drawer-backdrop", String(ratio));
      };
      scroller.addEventListener("scroll", onScroll, { passive: true });
      removeScrollFallback = () => scroller.removeEventListener("scroll", onScroll);
    }

    const onCancel = (e: Event) => {
      if (e.cancelable) {
        e.preventDefault();
        closeDrawer();
      }
    };

    const onClickBackdrop = (e: MouseEvent) => {
      if (!sheet.contains(e.target as Node)) {
        closeDrawer();
      }
    };

    drawer.addEventListener("cancel", onCancel);
    drawer.addEventListener("click", onClickBackdrop);

    return () => {
      observer.disconnect();
      removeScrollFallback?.();
      drawer.removeEventListener("cancel", onCancel);
      drawer.removeEventListener("click", onClickBackdrop);
    };
  }, [closeDrawer]);

  // Close drawer automatically on navigation
  useEffect(() => {
    if (drawerRef.current?.open) {
      drawerRef.current.close();
      setDrawerOpen(false);
    }
  }, [pathname]);

  const handleSignIn = async () => {
    await signInWithMcjpg(pathname || "/upload");
  };

  const handleSignOut = async () => {
    await authClient.signOut();
    window.location.reload();
  };

  const userInitial = user?.name?.trim().charAt(0).toUpperCase() || "U";

  return (
    <>
      <header ref={headerRef} className="site-header">
        <div className="mx-auto flex min-h-15 max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openDrawer}
              aria-label="打开导航菜单"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav-drawer"
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border md:hidden"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-base font-extrabold tracking-tight no-underline"
              style={{ color: "var(--text-primary)" }}
            >
              <img
                src="/logo.png"
                alt=""
                width={32}
                height={32}
                aria-hidden="true"
                className="h-8 w-8 shrink-0 rounded-lg object-contain"
              />
              <span className="flex items-baseline gap-1.5">
                <span>Mod-L10n</span>
                <span
                  className="hidden text-[11px] font-semibold sm:inline"
                  style={{ color: "var(--text-muted)" }}
                >
                  MCJPG
                </span>
              </span>
            </Link>
          </div>

          <nav aria-label="主导航" className="hidden md:block">
            <ul className="flex items-center gap-1" role="list">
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
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />

            {user ? (
              <div className="flex items-center gap-2">
                <span
                  className="hidden items-center gap-2 rounded-xl border px-2.5 py-1.5 text-sm font-medium sm:inline-flex"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-elevated)",
                    color: "var(--text-primary)",
                  }}
                >
                  {user.image ? (
                    <img
                      src={user.image}
                      alt=""
                      width={24}
                      height={24}
                      aria-hidden="true"
                      className="h-6 w-6 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold"
                      style={{
                        backgroundColor: "color-mix(in oklab, var(--brand) 16%, transparent)",
                        color: "var(--brand)",
                      }}
                      aria-hidden="true"
                    >
                      {userInitial}
                    </span>
                  )}
                  <span className="max-w-32 truncate">{user.name}</span>
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label="退出登录"
                  className="hidden min-h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors hover:bg-[var(--surface-elevated)] md:inline-flex"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>退出</span>
                </button>
              </div>
            ) : casdoorEnabled ? (
              <button
                type="button"
                onClick={handleSignIn}
                className="btn-primary px-3.5 text-sm"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>登录</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Mobile Swipeable Navigation Drawer (<dialog>) */}
      <dialog
        ref={drawerRef}
        id="mobile-nav-drawer"
        className="nav-drawer"
        aria-label="站点导航菜单"
      >
        <div ref={scrollerRef} className="nav-drawer-scroller">
          <nav ref={sheetRef} className="nav-drawer-sheet" aria-label="移动端主导航">
            <div
              className="flex items-center justify-between border-b pb-3"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <Link
                href="/"
                onClick={closeDrawer}
                className="inline-flex items-center gap-2 text-base font-extrabold no-underline"
                style={{ color: "var(--text-primary)" }}
              >
                <img
                  src="/logo.png"
                  alt=""
                  width={32}
                  height={32}
                  aria-hidden="true"
                  className="h-8 w-8 shrink-0 rounded-lg object-contain"
                />
                <span className="flex items-baseline gap-1.5">
                  <span>Mod-L10n</span>
                  <span className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                    MCJPG
                  </span>
                </span>
              </Link>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="关闭菜单"
                autoFocus
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-elevated)",
                  color: "var(--text-primary)",
                }}
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <ul className="mt-4 flex-1 space-y-1" role="list">
              {navItems.map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={closeDrawer}
                    className="nav-link w-full"
                    aria-current={isCurrent(href) ? "page" : undefined}
                  >
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                </li>
              ))}
            </ul>

            <div
              className="mt-4 border-t pt-4"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {user ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    {user.image ? (
                      <img
                        src={user.image}
                        alt=""
                        width={36}
                        height={36}
                        aria-hidden="true"
                        className="h-9 w-9 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                        style={{
                          backgroundColor: "color-mix(in oklab, var(--brand) 16%, transparent)",
                          color: "var(--brand)",
                        }}
                        aria-hidden="true"
                      >
                        {userInitial}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{user.name}</p>
                      <p className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                        {user.email}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="btn-secondary w-full text-sm"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>退出登录</span>
                  </button>
                </div>
              ) : casdoorEnabled ? (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="btn-primary w-full text-sm"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>MCJPG 通行证登录</span>
                </button>
              ) : null}
            </div>
          </nav>
        </div>
      </dialog>
    </>
  );
}
