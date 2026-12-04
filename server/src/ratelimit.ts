/** Fixed-window attempt counters (logins, sign-ups) and token buckets (match inputs). */

export class WindowLimiter {
  private readonly hits = new Map<string, { n: number; until: number }>();
  constructor(private readonly max: number, private readonly windowMs: number, private readonly now: () => number = Date.now) {}

  /** Counts an attempt for `key`; false once the key is over its limit for this window. */
  take(key: string): boolean {
    const t = this.now();
    const e = this.hits.get(key);
    if (!e || e.until <= t) { this.hits.set(key, { n: 1, until: t + this.windowMs }); this.sweep(t); return true; }
    e.n += 1;
    return e.n <= this.max;
  }

  /** Forget a key (a successful login clears the failures counted against it). */
  clear(key: string): void { this.hits.delete(key); }

  private sweep(t: number): void {
    if (this.hits.size < 5000) return;
    for (const [k, e] of this.hits) if (e.until <= t) this.hits.delete(k);
  }
}

/** Allows `rate` events a second on average, with bursts up to `burst`. */
export class TokenBucket {
  private tokens: number;
  private at: number;
  constructor(private readonly rate: number, private readonly burst: number, private readonly now: () => number = Date.now) {
    this.tokens = burst;
    this.at = now();
  }

  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.at) / 1000) * this.rate);
    this.at = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
