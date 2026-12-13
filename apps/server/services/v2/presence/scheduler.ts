import { sweepExpiredPresence } from "./store.js";

const SWEEP_INTERVAL_MS = 30_000;
let timer: NodeJS.Timeout | null = null;

/**
 * 每 30s 清一次过期会话。与 file-probe 滴灌调度器保持同样的范式：
 * 测试环境不启动、定时器 unref、重复调用幂等。
 */
export function startPresenceSweeper(): NodeJS.Timeout | null {
  if (timer) return timer;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return null;

  timer = setInterval(() => {
    sweepExpiredPresence();
  }, SWEEP_INTERVAL_MS);
  timer.unref();
  return timer;
}

export function stopPresenceSweeper(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}
