/**
 * 图片加载队列：限制同时加载的图片数量，并让相邻两次开始加载之间至少间隔一段时间。
 *
 * 用于封面镜像站这类有请求频率限制的图床，避免页面一打开就在一秒内把几十上百个封面请求全部发出去。
 * 队列本身不关心图片如何加载：拿到名额时调用 start，调用方在图片 load / error 后调用 release 归还名额。
 *
 * 发起间隔会自适应：一旦有图片加载失败（多半是被限流），间隔翻倍放慢；之后每成功一张逐步恢复到最快速度。
 */

export interface ImageLoadQueueOptions {
  /** 同时处于加载中的最大数量 */
  concurrency: number;
  /** 相邻两次开始加载之间的最小间隔（毫秒），即最快速度 */
  minInterval: number;
  /** 连续失败后放慢到的最大间隔（毫秒） */
  maxInterval: number;
  /** 单个名额的最长占用时间（毫秒），超时自动归还，避免卡住的请求拖死整个队列 */
  slotTimeout: number;
  now?: () => number;
  setTimer?: (callback: () => void, delay: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export type ImageLoadOutcome = "success" | "failure";

export interface ImageLoadTicket {
  /** 还在排队时取消；已开始加载则只归还名额，不影响发起速度 */
  cancel: () => void;
  /** 图片已加载完成或失败，归还名额；失败会让队列放慢 */
  release: (outcome: ImageLoadOutcome) => void;
}

interface QueueEntry {
  start: () => void;
  state: "pending" | "running" | "done";
  timeout: unknown;
}

export function createImageLoadQueue(options: ImageLoadQueueOptions) {
  const now = options.now ?? (() => Date.now());
  const setTimer =
    options.setTimer ?? ((callback: () => void, delay: number) => setTimeout(callback, delay));
  const clearTimer =
    options.clearTimer ??
    ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));

  const pending: QueueEntry[] = [];
  let running = 0;
  let interval = options.minInterval;
  let lastStartAt = Number.NEGATIVE_INFINITY;
  let pumpTimer: unknown = null;

  function adjustInterval(outcome: ImageLoadOutcome) {
    if (outcome === "failure") {
      interval = Math.min(options.maxInterval, Math.max(interval, options.minInterval) * 2);
      // 从失败这一刻起重新计算间隔，给图床一点喘息时间。
      lastStartAt = now();
    } else {
      interval = Math.max(options.minInterval, Math.round(interval * 0.75));
    }
  }

  function finish(entry: QueueEntry, outcome: ImageLoadOutcome | null) {
    if (entry.state === "pending") {
      entry.state = "done";
      const index = pending.indexOf(entry);
      if (index !== -1) pending.splice(index, 1);
      return;
    }
    if (entry.state !== "running") return;
    entry.state = "done";
    if (entry.timeout !== null) clearTimer(entry.timeout);
    running -= 1;
    if (outcome) adjustInterval(outcome);
    pump();
  }

  function schedulePump(wait: number) {
    if (pumpTimer !== null) clearTimer(pumpTimer);
    pumpTimer = setTimer(() => {
      pumpTimer = null;
      pump();
    }, wait);
  }

  function pump() {
    while (pending.length > 0 && running < options.concurrency) {
      const wait = lastStartAt + interval - now();
      if (wait > 0) {
        schedulePump(wait);
        return;
      }
      const entry = pending.shift()!;
      entry.state = "running";
      running += 1;
      lastStartAt = now();
      entry.timeout = setTimer(() => {
        entry.timeout = null;
        finish(entry, null);
      }, options.slotTimeout);
      entry.start();
    }
  }

  function request(start: () => void): ImageLoadTicket {
    const entry: QueueEntry = { start, state: "pending", timeout: null };
    pending.push(entry);
    pump();
    return {
      cancel: () => finish(entry, null),
      release: (outcome) => finish(entry, outcome),
    };
  }

  return {
    request,
    stats: () => ({ running, pending: pending.length, interval }),
  };
}

export type ImageLoadQueue = ReturnType<typeof createImageLoadQueue>;

/** 加载失败后的第 attempt 次重试（从 1 开始）需要等待多久；超出重试次数返回 null */
export function getImageRetryDelay(attempt: number, maxRetries = 3): number | null {
  if (attempt < 1 || attempt > maxRetries) return null;
  return 1500 * 2 ** (attempt - 1);
}

const loadedImageUrls = new Set<string>();

/** 记录已成功加载过的图片地址；再次出现时可直接显示（命中浏览器缓存），无需重新排队。 */
export function markImageLoaded(url: string) {
  loadedImageUrls.add(url);
}

export function hasImageLoaded(url: string): boolean {
  return loadedImageUrls.has(url);
}

/**
 * 封面镜像站共用的队列：同时最多 4 张，每张之间至少间隔 120ms（每秒最多发起约 8 个封面请求）；
 * 被限流时自动放慢，最慢每 2 秒一张。
 */
export const coverImageQueue = createImageLoadQueue({
  concurrency: 4,
  minInterval: 120,
  maxInterval: 2000,
  slotTimeout: 15000,
});
