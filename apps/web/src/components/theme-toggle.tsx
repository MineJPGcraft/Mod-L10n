"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type Scheme = "light" | "dark";

function getSystemScheme(): Scheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getEffectiveScheme(): Scheme {
  if (typeof document === "undefined") return "light";
  const meta = document.querySelector('meta[name="color-scheme"]');
  const val = meta?.getAttribute("content");
  if (val === "dark" || val === "light") return val;
  return getSystemScheme();
}

/**
 * Two-state color-scheme toggle following Modern Web Guidance:
 * - Only stores an explicit override in localStorage when diverging from OS preference
 * - Removes the stored key when reverting back to match OS preference
 * - Syncs across browser tabs via `storage` event
 */
export function ThemeToggle() {
  const [effective, setEffective] = useState<Scheme>("light");

  useEffect(() => {
    setEffective(getEffectiveScheme());

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setEffective(getEffectiveScheme());
    mq.addEventListener("change", sync);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== "color-scheme") return;
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) {
        meta.setAttribute("content", e.newValue ?? "light dark");
      }
      setEffective(getEffectiveScheme());
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggle = () => {
    const current = getEffectiveScheme();
    const target: Scheme = current === "dark" ? "light" : "dark";
    const system = getSystemScheme();
    const meta = document.querySelector('meta[name="color-scheme"]');

    try {
      if (target === system) {
        localStorage.removeItem("color-scheme");
        meta?.setAttribute("content", "light dark");
      } else {
        localStorage.setItem("color-scheme", target);
        meta?.setAttribute("content", target);
      }
    } catch {
      meta?.setAttribute("content", target);
    }

    setEffective(target);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={effective === "dark" ? "切换至浅色模式" : "切换至深色模式"}
      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border px-2.5 transition-colors hover:opacity-90"
      style={{
        borderColor: "var(--border-subtle)",
        backgroundColor: "var(--surface-elevated)",
        color: "var(--text-primary)",
      }}
    >
      {effective === "dark" ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
