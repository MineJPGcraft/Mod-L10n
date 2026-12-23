import pLimit from "p-limit";

export interface RateLimiterOptions {
  maxConcurrency: number;
  rpmLimit: number;
  tpmLimit: number;
  windowMs?: number;
}

interface UsageSample {
  timestamp: number;
  tokens: number;
}

/**
 * In-process LLM rate limiter combining concurrency capping (p-limit)
 * with a sliding-window RPM + TPM budget tracker.
 */
export class LlmRateLimiter {
  private readonly limitConcurrency: ReturnType<typeof pLimit>;
  private readonly rpmLimit: number;
  private readonly tpmLimit: number;
  private readonly windowMs: number;
  private samples: UsageSample[] = [];
  private gateChain: Promise<void> = Promise.resolve();

  constructor(options: RateLimiterOptions) {
    this.limitConcurrency = pLimit(Math.max(1, options.maxConcurrency));
    this.rpmLimit = Math.max(1, options.rpmLimit);
    this.tpmLimit = Math.max(500, options.tpmLimit);
    this.windowMs = options.windowMs ?? 60_000;
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0]!.timestamp <= cutoff) {
      this.samples.shift();
    }
  }

  private async reserveBudget(estimatedTokens: number): Promise<UsageSample> {
    const requestedTokens = Math.max(1, Math.min(estimatedTokens, this.tpmLimit));

    while (true) {
      const now = Date.now();
      this.prune(now);

      const usedRequests = this.samples.length;
      const usedTokens = this.samples.reduce((sum, s) => sum + s.tokens, 0);

      if (usedRequests < this.rpmLimit && usedTokens + requestedTokens <= this.tpmLimit) {
        const sample: UsageSample = { timestamp: now, tokens: requestedTokens };
        this.samples.push(sample);
        return sample;
      }

      const oldest = this.samples[0];
      const waitMs = oldest
        ? Math.max(50, oldest.timestamp + this.windowMs - now + 25)
        : 200;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  /**
   * Executes an LLM call while respecting concurrency, RPM, and TPM limits.
   * Returns both the result and reconciles actual token usage when reported.
   */
  async schedule<T>(
    estimatedTokens: number,
    fn: () => Promise<{ result: T; actualTokens?: number }>,
  ): Promise<T> {
    return this.limitConcurrency(async () => {
      // Serialize budget reservation to avoid concurrent burst overshoots
      let sample!: UsageSample;
      const acquire = this.gateChain.then(async () => {
        sample = await this.reserveBudget(estimatedTokens);
      });
      this.gateChain = acquire.catch(() => {});
      await acquire;

      const { result, actualTokens } = await fn();
      if (typeof actualTokens === "number" && actualTokens > 0) {
        sample.tokens = actualTokens;
      }
      return result;
    });
  }
}

export function estimateBatchTokens(entries: Record<string, string>): number {
  let chars = 0;
  for (const [k, v] of Object.entries(entries)) {
    chars += k.length + v.length + 10;
  }
  // Rough input + output estimate (~2.2 chars per token for mixed EN/ZH JSON)
  return Math.max(256, Math.ceil((chars / 2.2) * 2.1));
}
