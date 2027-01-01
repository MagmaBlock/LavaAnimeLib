/**
 * 播放页弹幕排版基线（对标 B 站 Web / App 观感）：
 * - 字号随播放器渲染高度平滑自适应，小屏克制精致、大屏舒展清晰；
 * - 行间距以 CSS line-height 倍数控制（plugin 防重叠引擎读取节点 clientHeight 排轨，
 *   因此 1.5× 行高 = 轨道间距 1.5× 字号：12px→18px、18px→27px、24px→36px）；
 * - 三档行间距偏好与字号范围一处维护，供播放器、设置面板与单测共用。
 */
export const DANMAKU_FONT_SIZE_MIN = 10;
export const DANMAKU_FONT_SIZE_MAX = 32;
export const DANMAKU_AUTO_FONT_SIZE_FALLBACK = 16;

export const DANMAKU_LINE_SPACING_VALUES = [
  "compact",
  "standard",
  "loose",
] as const;

export type DanmakuLineSpacing = (typeof DANMAKU_LINE_SPACING_VALUES)[number];

export const DANMAKU_DEFAULT_LINE_SPACING: DanmakuLineSpacing = "standard";

export interface DanmakuLineSpacingMeta {
  label: string;
  ratio: number;
  description: string;
}

export const DANMAKU_LINE_SPACING_META: Readonly<
  Record<DanmakuLineSpacing, DanmakuLineSpacingMeta>
> = Object.freeze({
  compact: Object.freeze({
    label: "紧凑",
    ratio: 1.3,
    description: "1.3× 行高 · 同屏可容纳更多行",
  }),
  standard: Object.freeze({
    label: "适中",
    ratio: 1.5,
    description: "1.5× 行高 · 对标 B 站舒适留白",
  }),
  loose: Object.freeze({
    label: "宽松",
    ratio: 1.75,
    description: "1.75× 行高 · 更疏朗透气",
  }),
});

export function isDanmakuLineSpacing(
  value: unknown,
): value is DanmakuLineSpacing {
  return (
    typeof value === "string" &&
    (DANMAKU_LINE_SPACING_VALUES as readonly string[]).includes(value)
  );
}

export function danmakuLineHeightForSpacing(spacing: unknown): number {
  const key = isDanmakuLineSpacing(spacing)
    ? spacing
    : DANMAKU_DEFAULT_LINE_SPACING;
  return DANMAKU_LINE_SPACING_META[key].ratio;
}

/**
 * 对标 B 站的自适应字号：按播放器渲染高度 h 平滑缩放。
 * f(h) = clamp(round(8 + 0.02 × h), 11, 25)
 * 实测锚点：211px 手机竖屏 → 12px；180px 极窄竖屏 → 12px；375px 手机横屏全屏 → 16px；
 * 460–540px 桌面窗口 → 17–19px；720–1080px 桌面全屏 → 22–25px。
 */
export function computeAutoDanmakuFontSize(height: number): number {
  if (!Number.isFinite(height) || height <= 0) {
    return DANMAKU_AUTO_FONT_SIZE_FALLBACK;
  }
  return Math.min(25, Math.max(11, Math.round(8 + height * 0.02)));
}
