"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { PackMergeItem } from "@mod-l10n/shared";

const STORAGE_KEY = "mod-l10n:merge-pack-items:v1";
const MAX_MERGE_ITEMS = 50;

interface PackBuilderContextValue {
  items: PackMergeItem[];
  isSelected: (artifactId: string) => boolean;
  toggleItem: (item: PackMergeItem) => void;
  removeItem: (artifactId: string) => void;
  clearItems: () => void;
}

const PackBuilderContext = createContext<PackBuilderContextValue | null>(null);

export function PackBuilderProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<PackMergeItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setItems(
            parsed.filter(
              (x): x is PackMergeItem =>
                Boolean(x) &&
                typeof x === "object" &&
                typeof (x as PackMergeItem).artifactId === "string" &&
                typeof (x as PackMergeItem).displayName === "string",
            ),
          );
        }
      }
    } catch {
      // Ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (items.length === 0) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [items, hydrated]);

  const isSelected = useCallback(
    (artifactId: string) => items.some((i) => i.artifactId === artifactId),
    [items],
  );

  const toggleItem = useCallback((item: PackMergeItem) => {
    setItems((prev) => {
      if (prev.some((x) => x.artifactId === item.artifactId)) {
        return prev.filter((x) => x.artifactId !== item.artifactId);
      }
      if (prev.length >= MAX_MERGE_ITEMS) {
        return prev;
      }
      return [...prev, item];
    });
  }, []);

  const removeItem = useCallback((artifactId: string) => {
    setItems((prev) => prev.filter((x) => x.artifactId !== artifactId));
  }, []);

  const clearItems = useCallback(() => {
    setItems([]);
  }, []);

  return (
    <PackBuilderContext.Provider
      value={{ items, isSelected, toggleItem, removeItem, clearItems }}
    >
      {children}
    </PackBuilderContext.Provider>
  );
}

export function usePackBuilder(): PackBuilderContextValue {
  const ctx = useContext(PackBuilderContext);
  if (!ctx) {
    throw new Error("usePackBuilder must be used within PackBuilderProvider");
  }
  return ctx;
}
