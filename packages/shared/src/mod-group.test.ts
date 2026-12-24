import { describe, expect, it } from "vitest";
import {
  buildModGroupHref,
  compareMcVersionsDesc,
  decodeModGroupSlug,
  normalizeModGroupKey,
  sortLoaders,
} from "./mod-group";

describe("mod-group helpers", () => {
  it("normalizes whitespace and case consistently", () => {
    expect(normalizeModGroupKey("  Sodium  ")).toBe("sodium");
    expect(normalizeModGroupKey("Xaero's   Minimap")).toBe("xaero's minimap");
    expect(normalizeModGroupKey("Create: Crafts & Additions")).toBe(
      "create: crafts & additions",
    );
  });

  it("round-trips ordinary, spaced, and slash-containing mod names through catch-all slugs", () => {
    const names = [
      "Sodium",
      "Xaero's Minimap",
      "Create: Crafts & Additions",
      "Alpha / Beta Mod",
      "暮色森林 Twilight Forest",
    ];

    for (const name of names) {
      const href = buildModGroupHref(name);
      const pathOnly = href.replace(/^\/mods\//, "");
      const segments = pathOnly.split("/");
      expect(decodeModGroupSlug(segments)).toBe(normalizeModGroupKey(name));
    }
  });

  it("preserves active plaza filters in mod group hrefs", () => {
    expect(buildModGroupHref("Sodium", { loader: "all", mcVersion: "" })).toBe(
      "/mods/sodium",
    );
    expect(
      buildModGroupHref("Sodium", { loader: "fabric", mcVersion: " 1.21.1 " }),
    ).toBe("/mods/sodium?loader=fabric&mcVersion=1.21.1");
  });

  it("sorts Minecraft versions newest-first with unknown last", () => {
    const sorted = ["1.12.2", "unknown", "1.21.4", "26.4", "1.20.1", "1.21.1", "26.1"].sort(
      compareMcVersionsDesc,
    );
    expect(sorted).toEqual(["26.4", "26.1", "1.21.4", "1.21.1", "1.20.1", "1.12.2", "unknown"]);
  });

  it("deduplicates and orders loaders canonically", () => {
    expect(sortLoaders(["forge", "fabric", "neoforge", "fabric"])).toEqual([
      "fabric",
      "neoforge",
      "forge",
    ]);
  });
});
