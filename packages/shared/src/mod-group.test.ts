import { describe, expect, it } from "vitest";
import {
  buildModGroupHref,
  compareMcVersionsDesc,
  decodeModGroupSlug,
  normalizeModGroupKey,
  normalizeModVersionKey,
  sortLoaders,
} from "./mod-group";
import {
  MC_RESOURCE_PACK_TARGETS,
  resolveDefaultTargetMcVersion,
} from "./pack-targets";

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

  it("normalizes mod versions and resolves target resource pack versions cleanly", () => {
    expect(normalizeModVersionKey("  0.9.4+MC26.4 ")).toBe("0.9.4+mc26.4");
    expect(resolveDefaultTargetMcVersion("26.4")).toBe("26.4");
    expect(resolveDefaultTargetMcVersion("1.21.0")).toBe("1.21.1");
    expect(resolveDefaultTargetMcVersion("1.21.9")).toBe("1.21.10");
    expect(resolveDefaultTargetMcVersion("1.16.4")).toBe("1.16.5");
    expect(resolveDefaultTargetMcVersion("1.12.2")).toBe("1.12.2");
    expect(resolveDefaultTargetMcVersion("1.7.10")).toBe("1.7.10");
    expect(resolveDefaultTargetMcVersion("unknown", "lang")).toBe("1.12.2");
    expect(resolveDefaultTargetMcVersion("unknown", "json")).toBe("1.21.1");

    const allValues = new Set(MC_RESOURCE_PACK_TARGETS.map((t) => t.value));
    expect(allValues.size).toBe(MC_RESOURCE_PACK_TARGETS.length);
  });
});
