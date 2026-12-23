import { describe, expect, it } from "vitest";
import { estimateBatchTokens, LlmRateLimiter, TaskCancelledError } from "./rate-limiter";
import { buildSanitizedSandboxEnv } from "./agent-fallback";

describe("@mod-l10n/translator", () => {
  it("enforces maxConcurrency and reconciles token budgets", async () => {
    const limiter = new LlmRateLimiter({
      maxConcurrency: 2,
      rpmLimit: 20,
      tpmLimit: 10_000,
      windowMs: 500,
    });

    let active = 0;
    let peak = 0;

    const tasks = Array.from({ length: 5 }, (_, idx) =>
      limiter.schedule(100, async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 20));
        active -= 1;
        return { result: idx, actualTokens: 120 };
      }),
    );

    const results = await Promise.all(tasks);
    expect(results).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("estimates batch tokens reasonably", () => {
    const tokens = estimateBatchTokens({
      "item.demo.sword": "Netherite Broadsword",
      "item.demo.desc": "Deals massive damage against undead mobs.",
    });
    expect(tokens).toBeGreaterThanOrEqual(256);
  });

  it("strips host secrets from sandbox environment", () => {
    const origDb = process.env.DATABASE_URL;
    const origR2 = process.env.R2_SECRET_ACCESS_KEY;
    process.env.DATABASE_URL = "postgres://secret";
    process.env.R2_SECRET_ACCESS_KEY = "super-secret-r2";

    const clean = buildSanitizedSandboxEnv();
    expect(clean.DATABASE_URL).toBeUndefined();
    expect(clean.R2_SECRET_ACCESS_KEY).toBeUndefined();

    if (origDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = origDb;
    if (origR2 === undefined) delete process.env.R2_SECRET_ACCESS_KEY;
    else process.env.R2_SECRET_ACCESS_KEY = origR2;
  });

  it("aborts immediately when AbortSignal is triggered", async () => {
    const limiter = new LlmRateLimiter({
      maxConcurrency: 1,
      rpmLimit: 1,
      tpmLimit: 1000,
      windowMs: 10_000,
    });
    const controller = new AbortController();
    controller.abort();

    await expect(
      limiter.schedule(100, async () => ({ result: "ok" }), controller.signal),
    ).rejects.toBeInstanceOf(TaskCancelledError);
  });
});
