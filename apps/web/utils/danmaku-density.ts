/**
 * 播放页弹幕密度控制：确定性时间窗均匀抽样（无随机抖动）。
 * 滚动弹幕与顶部/底部固定弹幕分别按固定时间窗限流，同一窗口内优先保留
 * 长度 ≥4 且含真实文字（非纯符号/纯数字）的弹幕；同分时优先更早出现的候选。
 */

export type DanmakuDensity = "compact" | "balanced" | "all";

export interface DanmakuDensityConfig {
  scrollIntervalMs: number;
  fixedIntervalMs: number;
}

export const DANMAKU_DENSITY_CONFIG: Record<
  Exclude<DanmakuDensity, "all">,
  DanmakuDensityConfig
> = {
  compact: {
    scrollIntervalMs: 1000,
    fixedIntervalMs: 2500,
  },
  balanced: {
    scrollIntervalMs: 450,
    fixedIntervalMs: 1500,
  },
};

export const DANMAKU_DENSITY_META: Readonly<
  Record<
    DanmakuDensity,
    {
      label: string;
      shortLabel: string;
      description: string;
      recommended?: boolean;
    }
  >
> = Object.freeze({
  compact: {
    label: "精简",
    shortLabel: "精简",
    description: "滚动约 1 条/秒，固定弹幕约每 2.5 秒 1 条",
  },
  balanced: {
    label: "适中",
    shortLabel: "适中",
    description: "滚动约 2.2 条/秒，固定弹幕约每 1.5 秒 1 条",
    recommended: true,
  },
  all: {
    label: "全部",
    shortLabel: "全部",
    description: "不做抽样，加载全部弹幕",
  },
});

export const DANMAKU_DENSITY_OPTIONS: readonly DanmakuDensity[] = Object.freeze([
  "compact",
  "balanced",
  "all",
]);

export interface DanmakuSampleItem {
  time: number;
  mode?: number;
  text: string;
}

interface CandidateEntry<T extends DanmakuSampleItem> {
  item: T;
  index: number;
  time: number;
  meaningful: boolean;
  hasLetter: boolean;
  length: number;
}

function describeCandidate<T extends DanmakuSampleItem>(
  item: T,
  index: number,
): CandidateEntry<T> {
  const text = typeof item?.text === "string" ? item.text.trim() : "";
  const length = Array.from(text).length;
  const hasLetter = /\p{L}/u.test(text);
  const rawTime = Number(item?.time);
  const time = Number.isFinite(rawTime) ? Math.max(0, rawTime) : 0;
  return {
    item,
    index,
    time,
    meaningful: hasLetter && length >= 4,
    hasLetter,
    length,
  };
}

/** 返回 true 表示 candidate 比 current 更值得保留。 */
function isBetterCandidate<T extends DanmakuSampleItem>(
  candidate: CandidateEntry<T>,
  current: CandidateEntry<T>,
): boolean {
  if (candidate.meaningful !== current.meaningful) {
    return candidate.meaningful;
  }
  if (candidate.hasLetter !== current.hasLetter) {
    return candidate.hasLetter;
  }
  if (candidate.length !== current.length) {
    return candidate.length > current.length;
  }
  if (candidate.time !== current.time) {
    return candidate.time < current.time;
  }
  return candidate.index < current.index;
}

function pickWindowCandidate<T extends DanmakuSampleItem>(
  buckets: Map<number, CandidateEntry<T>>,
  bucket: number,
  candidate: CandidateEntry<T>,
): void {
  const current = buckets.get(bucket);
  if (!current || isBetterCandidate(candidate, current)) {
    buckets.set(bucket, candidate);
  }
}

/**
 * 按密度档位对弹幕进行确定性时间窗抽样。
 * - `all`：原样返回全量副本；
 * - `compact` / `balanced`：每时间窗最多 1 条，滚动与固定弹幕分别限流；
 * - 不修改入参，输出按时间升序（同一时间保持原输入顺序）。
 */
export function sampleDanmakuByDensity<T extends DanmakuSampleItem>(
  comments: readonly T[],
  density: DanmakuDensity,
): T[] {
  if (!Array.isArray(comments) || comments.length === 0) return [];
  if (density === "all") return comments.slice();

  const config =
    DANMAKU_DENSITY_CONFIG[density] ??
    DANMAKU_DENSITY_CONFIG.balanced;
  const scrollBuckets = new Map<number, CandidateEntry<T>>();
  const fixedBuckets = new Map<number, CandidateEntry<T>>();

  for (let index = 0; index < comments.length; index += 1) {
    const candidate = describeCandidate(comments[index], index);
    const isFixed = candidate.item?.mode === 1 || candidate.item?.mode === 2;
    const intervalMs = isFixed
      ? config.fixedIntervalMs
      : config.scrollIntervalMs;
    const bucket = Math.floor((candidate.time * 1000) / intervalMs);
    pickWindowCandidate(
      isFixed ? fixedBuckets : scrollBuckets,
      bucket,
      candidate,
    );
  }

  const selected = [...scrollBuckets.values(), ...fixedBuckets.values()];
  selected.sort((a, b) => a.time - b.time || a.index - b.index);
  return selected.map((entry) => entry.item);
}

/** 统计当前加载/抽样后条数，供设置面板和状态条展示。 */
export function countDanmakuByDensity<T extends DanmakuSampleItem>(
  comments: readonly T[],
  density: DanmakuDensity,
): number {
  return sampleDanmakuByDensity(comments, density).length;
}
