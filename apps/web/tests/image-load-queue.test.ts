import { describe, expect, it } from "vitest";
import {
  createImageLoadQueue,
  getImageRetryDelay,
  hasImageLoaded,
  markImageLoaded,
} from "../utils/image-load-queue";

/** 可手动推进的假时钟，便于精确验证间隔与超时 */
function createFakeClock() {
  let current = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => current,
    setTimer: (callback: () => void, delay: number) => {
      const id = nextId++;
      timers.set(id, { at: current + delay, callback });
      return id;
    },
    clearTimer: (id: unknown) => {
      timers.delete(id as number);
    },
    advance(ms: number) {
      const target = current + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        current = due[1].at;
        due[1].callback();
      }
      current = target;
    },
  };
}

function setup(
  overrides: Partial<{ concurrency: number; minInterval: number; maxInterval: number; slotTimeout: number }> = {},
) {
  const clock = createFakeClock();
  const queue = createImageLoadQueue({
    concurrency: 2,
    minInterval: 100,
    maxInterval: 1000,
    slotTimeout: 5000,
    ...overrides,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { clock, queue };
}

describe("createImageLoadQueue", () => {
  it("相邻两次开始加载之间至少间隔 minInterval", () => {
    const { clock, queue } = setup({ concurrency: 10 });
    const startedAt: number[] = [];
    for (let i = 0; i < 4; i++) queue.request(() => startedAt.push(clock.now()));

    expect(startedAt).toEqual([0]);
    clock.advance(1000);
    expect(startedAt).toEqual([0, 100, 200, 300]);
  });

  it("同时加载的数量不超过 concurrency，归还名额后继续", () => {
    const { clock, queue } = setup();
    const started: number[] = [];
    const tickets = [0, 1, 2, 3].map((i) => queue.request(() => started.push(i)));

    clock.advance(1000);
    expect(started).toEqual([0, 1]);
    expect(queue.stats()).toMatchObject({ running: 2, pending: 2 });

    tickets[0].release("success");
    clock.advance(1000);
    expect(started).toEqual([0, 1, 2]);

    tickets[1].release("success");
    tickets[2].release("success");
    clock.advance(1000);
    expect(started).toEqual([0, 1, 2, 3]);
  });

  it("排队中取消的请求不会再开始", () => {
    const { clock, queue } = setup({ concurrency: 1 });
    const started: number[] = [];
    const first = queue.request(() => started.push(1));
    const second = queue.request(() => started.push(2));
    queue.request(() => started.push(3));

    second.cancel();
    first.release("success");
    clock.advance(1000);
    expect(started).toEqual([1, 3]);
  });

  it("重复 release 不会多归还名额", () => {
    const { clock, queue } = setup({ concurrency: 1 });
    const started: number[] = [];
    const first = queue.request(() => started.push(1));
    queue.request(() => started.push(2));
    queue.request(() => started.push(3));

    first.release("success");
    first.release("success");
    clock.advance(1000);
    expect(started).toEqual([1, 2]);
    expect(queue.stats().running).toBe(1);
  });

  it("占用超时的名额会自动归还，避免队列卡死", () => {
    const { clock, queue } = setup({ concurrency: 1, slotTimeout: 3000 });
    const started: number[] = [];
    queue.request(() => started.push(1));
    queue.request(() => started.push(2));

    clock.advance(2999);
    expect(started).toEqual([1]);
    clock.advance(1);
    expect(started).toEqual([1, 2]);
  });
});

describe("自适应放慢", () => {
  it("加载失败后间隔翻倍，且从失败时刻重新计时", () => {
    const { clock, queue } = setup({ concurrency: 10 });
    const startedAt: number[] = [];
    const first = queue.request(() => startedAt.push(clock.now()));
    queue.request(() => startedAt.push(clock.now()));

    clock.advance(50);
    first.release("failure");
    expect(queue.stats().interval).toBe(200);
    clock.advance(199);
    expect(startedAt).toEqual([0]);
    clock.advance(1);
    expect(startedAt).toEqual([0, 250]);
  });

  it("连续失败不会超过 maxInterval，成功后逐步恢复到 minInterval", () => {
    // slotTimeout 设得足够大，保证模拟 5 秒加载过程时名额不会先被超时收回。
    const { clock, queue } = setup({ concurrency: 10, slotTimeout: 60000 });
    for (let i = 0; i < 6; i++) {
      const ticket = queue.request(() => {});
      clock.advance(5000);
      ticket.release("failure");
    }
    expect(queue.stats().interval).toBe(1000);

    for (let i = 0; i < 20; i++) {
      const ticket = queue.request(() => {});
      clock.advance(5000);
      ticket.release("success");
    }
    expect(queue.stats().interval).toBe(100);
  });

  it("取消或超时归还名额不影响发起速度", () => {
    const { clock, queue } = setup({ concurrency: 1, slotTimeout: 300 });
    const ticket = queue.request(() => {});
    ticket.cancel();
    queue.request(() => {});
    clock.advance(1000);
    expect(queue.stats().interval).toBe(100);
  });
});

describe("getImageRetryDelay", () => {
  it("按指数退避，超出次数后不再重试", () => {
    expect(getImageRetryDelay(1)).toBe(1500);
    expect(getImageRetryDelay(2)).toBe(3000);
    expect(getImageRetryDelay(3)).toBe(6000);
    expect(getImageRetryDelay(4)).toBeNull();
    expect(getImageRetryDelay(2, 1)).toBeNull();
    expect(getImageRetryDelay(0)).toBeNull();
  });
});

describe("markImageLoaded", () => {
  it("记录已加载过的地址", () => {
    expect(hasImageLoaded("https://example.com/a.jpg")).toBe(false);
    markImageLoaded("https://example.com/a.jpg");
    expect(hasImageLoaded("https://example.com/a.jpg")).toBe(true);
  });
});
