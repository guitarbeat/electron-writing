/**
 * Small in-memory limiter for failed passcode attempts.
 *
 * Serverless instances don't share memory, so this is best-effort, but it stops trivial
 * brute-forcing of the 4-digit passcode from a single client. Only failures count, so the
 * 3-wrong-tries easter egg (which then logs in with the hint) still works.
 */
export interface RateLimiterOptions {
  maxFailures: number;
  windowMs: number;
  now?: () => number;
}

interface Bucket {
  failures: number;
  windowStart: number;
}

export class FailureRateLimiter {
  private buckets = new Map<string, Bucket>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor({ maxFailures, windowMs, now = Date.now }: RateLimiterOptions) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.now = now;
  }

  private current(key: string): Bucket | undefined {
    const bucket = this.buckets.get(key);
    if (bucket && this.now() - bucket.windowStart >= this.windowMs) {
      this.buckets.delete(key);
      return undefined;
    }
    return bucket;
  }

  /** Seconds until the key may try again, or 0 if it is not blocked. */
  retryAfterSeconds(key: string): number {
    const bucket = this.current(key);
    if (!bucket || bucket.failures < this.maxFailures) return 0;
    return Math.max(1, Math.ceil((bucket.windowStart + this.windowMs - this.now()) / 1000));
  }

  recordFailure(key: string): void {
    const bucket = this.current(key);
    if (bucket) {
      bucket.failures += 1;
    } else {
      this.buckets.set(key, { failures: 1, windowStart: this.now() });
    }
    if (this.buckets.size > 10_000) this.prune();
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private prune(): void {
    for (const key of this.buckets.keys()) this.current(key);
  }
}

/** 10 failed passcode attempts per client per 15 minutes. */
export const passcodeLimiter = new FailureRateLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });
