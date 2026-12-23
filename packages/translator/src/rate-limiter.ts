import pLimit from "p-limit";

export class TaskCancelledError extends Error {
  constructor(message = "任务已取消") {
    super(message);
    this.name = "TaskCancelledError";
  }
}

export function isTaskCancelledError(err: unknown): boolean {
  if (err instanceof TaskCancelledError) return true;
  if (err && typeof err === "object" && "name" in err) {
    const name = String((err as { name?: unknown }).name);
    if (name === "TaskCancelledError" || name === "AbortError") return true;
  }
  return false;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new TaskCancelledError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new TaskCancelledError());
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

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
 * with a sliding-window RPM + TPM budget tracker and AbortSignal support.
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

  private async reserveBudget(
    estimatedTokens: number,
    abortSignal?: AbortSignal,
  ): Promise<UsageSample> {
    const requestedTokens = Math.max(1, Math.min(estimatedTokens, this.tpmLimit));

    while (true) {
      if (abortSignal?.aborted) {
        throw new TaskCancelledError();
      }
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
      await sleepAbortable(waitMs, abortSignal);
    }
  }

  /**
   * Executes an LLM call while respecting concurrency, RPM, TPM limits, and AbortSignal.
   */
  async schedule<T>(
    estimatedTokens: number,
    fn: () => Promise<{ result: T; actualTokens?: number }>,
    abortSignal?: AbortSignal,
  ): Promise<T> {
    if (abortSignal?.aborted) {
      throw new TaskCancelledError();
    }

    return this.limitConcurrency(async () => {
      if (abortSignal?.aborted) {
        throw new TaskCancelledError();
      }

      // Serialize budget reservation to avoid concurrent burst overshoots
      let sample!: UsageSample;
      const acquire = this.gateChain.then(async () => {
        sample = await this.reserveBudget(estimatedTokens, abortSignal);
      });
      this.gateChain = acquire.catch(() => {});
      await acquire;

      if (abortSignal?.aborted) {
        throw new TaskCancelledError();
      }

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
