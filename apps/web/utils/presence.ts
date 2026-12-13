import type { PresenceStatus } from "@lavaanime/shared";

export interface PresencePlaybackPayload {
  animeId: number;
  episode: string | null;
  fileName: string | null;
  currentTime: number | null;
  duration: number | null;
  playing: boolean;
}

/** 秒 → `12:34` / `1:02:03`，非法值返回 `--:--`。 */
export function formatClock(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export interface PlaybackProgressInput {
  currentTime: number | null;
  duration: number | null;
  playing: boolean;
  lastSeenAt: string | number | Date;
  now?: number;
}

/**
 * 管理员页面 10s 才轮询一次，播放中的进度用「上次心跳 + 已过去秒数」本地外推，
 * 让进度条在两次轮询之间也是平滑的。
 */
export function extrapolateProgress(input: PlaybackProgressInput): {
  currentTime: number | null;
  percent: number;
} {
  if (input.currentTime == null || !Number.isFinite(input.currentTime)) {
    return { currentTime: null, percent: 0 };
  }

  const lastSeen = new Date(input.lastSeenAt).getTime();
  const now = input.now ?? Date.now();
  const delta =
    input.playing && Number.isFinite(lastSeen) ? Math.max(0, (now - lastSeen) / 1000) : 0;

  let current = Math.max(0, input.currentTime + delta);

  if (input.duration != null && Number.isFinite(input.duration) && input.duration > 0) {
    current = Math.min(current, input.duration);
    return {
      currentTime: current,
      percent: Math.min(100, Math.max(0, (current / input.duration) * 100)),
    };
  }

  return { currentTime: current, percent: 0 };
}

export interface PresenceStatusMeta {
  label: string;
  type: "success" | "warning" | "default";
}

export const PRESENCE_STATUS_META: Record<PresenceStatus, PresenceStatusMeta> = {
  playing: { label: "播放中", type: "success" },
  paused: { label: "暂停中", type: "warning" },
  browsing: { label: "浏览中", type: "default" },
};

export function statusMeta(status: PresenceStatus): PresenceStatusMeta {
  return PRESENCE_STATUS_META[status] ?? PRESENCE_STATUS_META.browsing;
}

/** 「刚刚 / N 秒前 / N 分钟前 / HH:mm」。 */
export function relativeTimeLabel(
  iso: string,
  now = Date.now(),
  formatter: (date: Date) => string = (date) =>
    `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
): string {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return "未知";
  const diff = Math.max(0, now - time);
  if (diff < 5_000) return "刚刚";
  if (diff < 60_000) return `${Math.floor(diff / 1000)} 秒前`;
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  return formatter(new Date(time));
}

/** 把最大值向上取整成 1/1.5/2/3/5×10ⁿ，让 Y 轴刻度好看且不会除零。 */
export function niceMaxValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const normalized = value / base;
  const step =
    normalized <= 1 ? 1 : normalized <= 1.5 ? 1.5 : normalized <= 2 ? 2 : normalized <= 3 ? 3 : normalized <= 5 ? 5 : 10;
  return step * base;
}

export interface ChartGeometryPoint {
  x: number;
  y: number;
  value: number;
  index: number;
}

/**
 * 生成折线坐标。0 个点返回空数组；1 个点复制成一条横线，避免除零和 NaN。
 */
export function buildChartGeometry(
  values: number[],
  width: number,
  height: number,
  maxValue: number,
  paddingY = 0
): ChartGeometryPoint[] {
  if (values.length === 0) return [];

  const safeMax = maxValue > 0 ? maxValue : 1;
  const plotHeight = Math.max(1, height - paddingY * 2);

  const toY = (value: number) => {
    const ratio = Math.min(1, Math.max(0, value / safeMax));
    return height - paddingY - ratio * plotHeight;
  };

  if (values.length === 1) {
    const y = toY(values[0]);
    return [
      { x: 0, y, value: values[0], index: 0 },
      { x: width, y, value: values[0], index: 0 },
    ];
  }

  return values.map((value, index) => ({
    x: (index / (values.length - 1)) * width,
    y: toY(value),
    value,
    index,
  }));
}

export function toPolylinePoints(points: ChartGeometryPoint[]): string {
  return points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ");
}

/** 面积图闭合路径；只有一条横线时也能正常闭合。 */
export function toAreaPath(
  points: ChartGeometryPoint[],
  width: number,
  height: number
): string {
  if (points.length === 0) return "";
  const line = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(" ");
  return `${line} L${width},${height} L0,${height} Z`;
}

/** 从鼠标横向比例换算最近的数据点下标。 */
export function indexFromRatio(ratio: number, length: number): number {
  if (length <= 0) return -1;
  const clamped = Math.min(1, Math.max(0, ratio));
  return Math.round(clamped * (length - 1));
}

/** 等距挑选 N 个下标用于 X 轴时间标签。 */
export function pickLabelIndices(length: number, count = 5): number[] {
  if (length <= 0) return [];
  if (length === 1) return [0];
  const size = Math.max(2, count);
  const indices = new Set<number>();
  for (let i = 0; i < size; i += 1) {
    indices.add(Math.round((i / (size - 1)) * (length - 1)));
  }
  return [...indices].sort((a, b) => a - b);
}
