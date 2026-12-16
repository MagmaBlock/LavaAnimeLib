import { describe, it, expect } from "vitest";
import { SlidingWindowRateLimiter } from "../../common/tools/sliding-window-rate-limit.js";

describe("SlidingWindowRateLimiter", () => {
  it("窗口内达到上限后拒绝并返回 retryAfter", () => {
    let now = 1_000_000;
    const limiter = new SlidingWindowRateLimiter({
      windowMs: 60_000,
      max: 2,
      now: () => now,
    });

    expect(limiter.check("ip1").allowed).toBe(true);
    now += 1000;
    expect(limiter.check("ip1").allowed).toBe(true);
    now += 1000;
    const blocked = limiter.check("ip1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfter).toBeGreaterThan(0);

    // 最早一次命中滑出窗口后恢复
    now = 1_000_000 + 60_001;
    expect(limiter.check("ip1").allowed).toBe(true);
  });

  it("不同 key 互不影响", () => {
    const limiter = new SlidingWindowRateLimiter({
      windowMs: 60_000,
      max: 1,
    });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    expect(limiter.check("b").allowed).toBe(true);
  });

  it("reset 可清空单个或全部 key", () => {
    const limiter = new SlidingWindowRateLimiter({
      windowMs: 60_000,
      max: 1,
    });
    limiter.check("a");
    limiter.check("b");
    limiter.reset("a");
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("b").allowed).toBe(false);
    limiter.reset();
    expect(limiter.check("b").allowed).toBe(true);
  });
});
