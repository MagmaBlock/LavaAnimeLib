export interface RateLimitResult {
  allowed: boolean;
  /** 被限流时建议等待的秒数（至少 1） */
  retryAfter: number;
  remaining: number;
}

export interface SlidingWindowOptions {
  windowMs: number;
  max: number;
  /** 测试可注入当前时间 */
  now?: () => number;
}

/**
 * 进程内滑动窗口限流：按 key 记录命中时间戳，窗口内达到上限即拒绝。
 * 单进程部署足够；重启清零。并发配额安全仍由数据库事务行锁保证。
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly max: number;
  private readonly now: () => number;

  constructor(options: SlidingWindowOptions) {
    this.windowMs = Math.max(1, options.windowMs);
    this.max = Math.max(1, options.max);
    this.now = options.now ?? (() => Date.now());
  }

  check(key: string): RateLimitResult {
    const now = this.now();
    const windowStart = now - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((time) => time > windowStart);

    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      const retryAfter = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return { allowed: false, retryAfter, remaining: 0 };
    }

    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) this.sweep(now);
    return { allowed: true, retryAfter: 0, remaining: this.max - recent.length };
  }

  reset(key?: string): void {
    if (key === undefined) {
      this.hits.clear();
      return;
    }
    this.hits.delete(key);
  }

  private sweep(now: number): void {
    const windowStart = now - this.windowMs;
    for (const [key, times] of this.hits) {
      if (!times.some((time) => time > windowStart)) this.hits.delete(key);
    }
  }
}
