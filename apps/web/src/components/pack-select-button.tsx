"use client";

import { Check, Layers } from "lucide-react";
import type { PackMergeItem } from "@mod-l10n/shared";
import { usePackBuilder } from "./pack-builder-context";

export function PackSelectButton({
  item,
  compact = false,
}: {
  item: PackMergeItem;
  compact?: boolean;
}) {
  const { isSelected, toggleItem } = usePackBuilder();
  const selected = isSelected(item.artifactId);

  return (
    <button
      type="button"
      onClick={() => toggleItem(item)}
      aria-pressed={selected}
      className={
        compact
          ? "btn-secondary min-h-9 px-2.5 py-1 text-xs"
          : "btn-secondary text-sm"
      }
      style={
        selected
          ? {
              borderColor: "var(--brand)",
              backgroundColor: "color-mix(in oklab, var(--brand) 12%, var(--surface-card))",
              color: "var(--brand)",
            }
          : undefined
      }
    >
      {selected ? (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>已选拼包</span>
        </>
      ) : (
        <>
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>加入拼包</span>
        </>
      )}
    </button>
  );
}
