import type { DanmakuDensity } from "./danmaku-density";
import {
  DANMAKU_DEFAULT_LINE_SPACING,
  DANMAKU_FONT_SIZE_MAX,
  DANMAKU_FONT_SIZE_MIN,
  isDanmakuLineSpacing,
  type DanmakuLineSpacing,
} from "./danmaku-typography";

export type DanmakuArea = "quarter" | "half" | "threeQuarter" | "full";

export interface DanmakuPreferences {
  /** 密度档位：精简 / 适中（默认） / 全部 */
  density: DanmakuDensity;
  /** 不透明度 0.2–1，默认 0.8 */
  opacity: number;
  /** 显示区域：1/4、半屏（默认）、3/4、满屏 */
  area: DanmakuArea;
  /** 手动字号 10–32px；null 表示随播放器尺寸自适应 */
  fontSize: number | null;
  /** 行间距：紧凑 1.3× / 适中 1.5×（默认，对标 B 站）/ 宽松 1.75× */
  lineSpacing: DanmakuLineSpacing;
  /** 滚动持续秒数：越大越慢，默认 8s */
  speed: number;
  showScroll: boolean;
  showTop: boolean;
  showBottom: boolean;
  antiOverlap: boolean;
  synchronousPlayback: boolean;
}

export const DANMAKU_PREFERENCES_KEY = "danmakuPreferences";

export const DANMAKU_DEFAULT_PREFERENCES: DanmakuPreferences = Object.freeze({
  density: "balanced",
  opacity: 0.8,
  area: "half",
  fontSize: null,
  lineSpacing: DANMAKU_DEFAULT_LINE_SPACING,
  speed: 8,
  showScroll: true,
  showTop: true,
  showBottom: true,
  antiOverlap: true,
  synchronousPlayback: true,
});

const DANMAKU_AREA_VALUES: readonly DanmakuArea[] = [
  "quarter",
  "half",
  "threeQuarter",
  "full",
];

const DANMAKU_AREA_MARGINS: Record<DanmakuArea, [number, string]> = {
  quarter: [10, "75%"],
  half: [10, "50%"],
  threeQuarter: [10, "25%"],
  full: [10, "0%"],
};

export function danmakuMarginForArea(area: DanmakuArea): [number, string] {
  return [...(DANMAKU_AREA_MARGINS[area] ?? DANMAKU_AREA_MARGINS.half)] as [
    number,
    string,
  ];
}

export function normalizeDanmakuPreferences(raw: unknown): DanmakuPreferences {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const density: DanmakuDensity =
    input.density === "compact" ||
    input.density === "balanced" ||
    input.density === "all"
      ? input.density
      : DANMAKU_DEFAULT_PREFERENCES.density;
  const opacityRaw = Number(input.opacity);
  const opacity = Number.isFinite(opacityRaw)
    ? Math.min(1, Math.max(0.2, opacityRaw))
    : DANMAKU_DEFAULT_PREFERENCES.opacity;
  const area: DanmakuArea = DANMAKU_AREA_VALUES.includes(
    input.area as DanmakuArea,
  )
    ? (input.area as DanmakuArea)
    : DANMAKU_DEFAULT_PREFERENCES.area;
  const fontSizeRaw = Number(input.fontSize);
  const fontSize =
    typeof input.fontSize === "number" &&
    Number.isFinite(fontSizeRaw) &&
    fontSizeRaw > 0
      ? Math.min(
          DANMAKU_FONT_SIZE_MAX,
          Math.max(DANMAKU_FONT_SIZE_MIN, Math.round(fontSizeRaw)),
        )
      : null;
  const lineSpacing: DanmakuLineSpacing = isDanmakuLineSpacing(
    input.lineSpacing,
  )
    ? input.lineSpacing
    : DANMAKU_DEFAULT_LINE_SPACING;
  const speedRaw = Number(input.speed);
  const speed = Number.isFinite(speedRaw)
    ? Math.min(10, Math.max(1, Math.round(speedRaw)))
    : DANMAKU_DEFAULT_PREFERENCES.speed;
  const readBool = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  return {
    density,
    opacity,
    area,
    fontSize,
    lineSpacing,
    speed,
    showScroll: readBool(
      input.showScroll,
      DANMAKU_DEFAULT_PREFERENCES.showScroll,
    ),
    showTop: readBool(input.showTop, DANMAKU_DEFAULT_PREFERENCES.showTop),
    showBottom: readBool(
      input.showBottom,
      DANMAKU_DEFAULT_PREFERENCES.showBottom,
    ),
    antiOverlap: readBool(
      input.antiOverlap,
      DANMAKU_DEFAULT_PREFERENCES.antiOverlap,
    ),
    synchronousPlayback: readBool(
      input.synchronousPlayback,
      DANMAKU_DEFAULT_PREFERENCES.synchronousPlayback,
    ),
  };
}

export function danmakuModesForPreferences(
  preferences: Pick<DanmakuPreferences, "showScroll" | "showTop" | "showBottom">,
): number[] {
  const modes: number[] = [];
  if (preferences.showScroll) modes.push(0);
  if (preferences.showTop) modes.push(1);
  if (preferences.showBottom) modes.push(2);
  return modes;
}
