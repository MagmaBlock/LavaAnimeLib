import { describe, expect, it } from "vitest";
import {
  DANMAKU_AUTO_FONT_SIZE_FALLBACK,
  DANMAKU_DEFAULT_LINE_SPACING,
  DANMAKU_FONT_SIZE_MAX,
  DANMAKU_FONT_SIZE_MIN,
  DANMAKU_LINE_SPACING_META,
  DANMAKU_LINE_SPACING_VALUES,
  computeAutoDanmakuFontSize,
  danmakuLineHeightForSpacing,
} from "../utils/danmaku-typography";
import {
  DANMAKU_DEFAULT_PREFERENCES,
  DANMAKU_PREFERENCES_KEY,
  normalizeDanmakuPreferences,
} from "../utils/danmaku-preferences";

describe("弹幕字号自适应（对标 B 站，按播放器高度平滑缩放）", () => {
  it("手机竖屏小窗高度 180–211px 字号约 12px（11.5–12.5px）", () => {
    // 375×812 竖屏实机播放器高约 210.9px，320×568 约 180px
    expect(computeAutoDanmakuFontSize(210.9)).toBe(12);
    expect(computeAutoDanmakuFontSize(180)).toBe(12);
    for (const h of [160, 180, 200, 210.9]) {
      const size = computeAutoDanmakuFontSize(h);
      expect(size).toBeGreaterThanOrEqual(11);
      expect(size).toBeLessThanOrEqual(12.5);
    }
  });

  it("手机横屏全屏高度约 375px 字号约 15–16px", () => {
    expect(computeAutoDanmakuFontSize(375)).toBe(16);
    for (const h of [360, 375, 390]) {
      const size = computeAutoDanmakuFontSize(h);
      expect(size).toBeGreaterThanOrEqual(15);
      expect(size).toBeLessThanOrEqual(16.5);
    }
  });

  it("桌面非全屏窗口高度 460–540px 字号约 17–19px", () => {
    expect(computeAutoDanmakuFontSize(460)).toBe(17);
    expect(computeAutoDanmakuFontSize(500)).toBe(18);
    expect(computeAutoDanmakuFontSize(540)).toBe(19);
    for (const h of [450, 460, 480, 500, 520, 540, 560]) {
      const size = computeAutoDanmakuFontSize(h);
      expect(size).toBeGreaterThanOrEqual(17);
      expect(size).toBeLessThanOrEqual(19);
    }
  });

  it("桌面全屏高度 720–1080px 字号约 22–25px 且上限封顶 25px", () => {
    expect(computeAutoDanmakuFontSize(720)).toBe(22);
    expect(computeAutoDanmakuFontSize(900)).toBe(25);
    expect(computeAutoDanmakuFontSize(1080)).toBe(25);
    for (const h of [720, 800, 900, 1000, 1080, 1440]) {
      const size = computeAutoDanmakuFontSize(h);
      expect(size).toBeGreaterThanOrEqual(22);
      expect(size).toBeLessThanOrEqual(25);
    }
  });

  it("随高度单调不减，异常高度回退 16px，极矮/极高有上下限", () => {
    const heights = [120, 160, 180, 210.9, 260, 320, 375, 420, 480, 540, 720, 900, 1200];
    const sizes = heights.map((h) => computeAutoDanmakuFontSize(h));
    for (let i = 1; i < sizes.length; i += 1) {
      expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]);
    }
    expect(computeAutoDanmakuFontSize(0)).toBe(DANMAKU_AUTO_FONT_SIZE_FALLBACK);
    expect(computeAutoDanmakuFontSize(-10)).toBe(DANMAKU_AUTO_FONT_SIZE_FALLBACK);
    expect(computeAutoDanmakuFontSize(Number.NaN)).toBe(
      DANMAKU_AUTO_FONT_SIZE_FALLBACK,
    );
    expect(computeAutoDanmakuFontSize(50)).toBe(11);
    expect(computeAutoDanmakuFontSize(3000)).toBe(25);
  });
});

describe("弹幕行间距（对标 B 站约 1.5× 行高）", () => {
  it("三档行高倍数：紧凑 1.3× / 适中 1.5×（默认）/ 宽松 1.75×", () => {
    expect(DANMAKU_DEFAULT_LINE_SPACING).toBe("standard");
    expect(DANMAKU_LINE_SPACING_VALUES).toEqual(["compact", "standard", "loose"]);
    expect(danmakuLineHeightForSpacing("compact")).toBe(1.3);
    expect(danmakuLineHeightForSpacing("standard")).toBe(1.5);
    expect(danmakuLineHeightForSpacing("loose")).toBe(1.75);
    expect(danmakuLineHeightForSpacing("unknown")).toBe(1.5);
    expect(danmakuLineHeightForSpacing(undefined)).toBe(1.5);
    expect(DANMAKU_LINE_SPACING_META.standard.label).toBe("适中");
    expect(DANMAKU_LINE_SPACING_META.standard.description).toContain("B 站");
    expect(DANMAKU_LINE_SPACING_META.compact.label).toBe("紧凑");
    expect(DANMAKU_LINE_SPACING_META.loose.label).toBe("宽松");
  });

  it("默认 1.5× 行高落在 B 站区间 1.45–1.55，轨道高度示例 12→18 / 18→27 / 24→36px", () => {
    const ratio = danmakuLineHeightForSpacing("standard");
    expect(ratio).toBeGreaterThanOrEqual(1.45);
    expect(ratio).toBeLessThanOrEqual(1.55);
    expect(12 * ratio).toBe(18);
    expect(18 * ratio).toBe(27);
    expect(24 * ratio).toBe(36);
    // 旧版插件内联 1.125 行高：12px 轨道仅 13.5px，新行高至少拉开 4.5px 呼吸间距
    expect(12 * ratio).toBeGreaterThan(12 * 1.125);
    expect(danmakuLineHeightForSpacing("compact")).toBeLessThan(ratio);
    expect(danmakuLineHeightForSpacing("loose")).toBeGreaterThan(ratio);
  });
});

describe("弹幕偏好（字号 10–32px 与行间距持久化归一化）", () => {
  it("默认开启自适应字号并采用 1.5× 适中行间距，字号范围 10–32px", () => {
    expect(DANMAKU_FONT_SIZE_MIN).toBe(10);
    expect(DANMAKU_FONT_SIZE_MAX).toBe(32);
    expect(DANMAKU_DEFAULT_PREFERENCES.fontSize).toBeNull();
    expect(DANMAKU_DEFAULT_PREFERENCES.lineSpacing).toBe("standard");
    expect(normalizeDanmakuPreferences(null)).toEqual(DANMAKU_DEFAULT_PREFERENCES);
  });

  it("校验 lineSpacing 三档：合法保留，缺省/非法回退 standard", () => {
    expect(normalizeDanmakuPreferences({ lineSpacing: "compact" }).lineSpacing).toBe("compact");
    expect(normalizeDanmakuPreferences({ lineSpacing: "standard" }).lineSpacing).toBe("standard");
    expect(normalizeDanmakuPreferences({ lineSpacing: "loose" }).lineSpacing).toBe("loose");
    expect(normalizeDanmakuPreferences({ lineSpacing: "wide" }).lineSpacing).toBe("standard");
    expect(normalizeDanmakuPreferences({}).lineSpacing).toBe("standard");
    // 旧版本本地存储没有 lineSpacing 字段，升级后自动补默认值且不丢其他偏好
    const legacy = normalizeDanmakuPreferences({
      density: "all",
      opacity: 0.6,
      area: "full",
      fontSize: 20,
      speed: 10,
      showTop: false,
      antiOverlap: false,
    });
    expect(legacy).toMatchObject({
      density: "all",
      opacity: 0.6,
      area: "full",
      fontSize: 20,
      lineSpacing: "standard",
      speed: 10,
      showTop: false,
      antiOverlap: false,
    });
  });

  it("手动字号支持 10–32px（含小屏 10/11px），越界自动收敛", () => {
    expect(normalizeDanmakuPreferences({ fontSize: 10 }).fontSize).toBe(10);
    expect(normalizeDanmakuPreferences({ fontSize: 11 }).fontSize).toBe(11);
    expect(normalizeDanmakuPreferences({ fontSize: 9 }).fontSize).toBe(10);
    expect(normalizeDanmakuPreferences({ fontSize: 40 }).fontSize).toBe(32);
    expect(normalizeDanmakuPreferences({ fontSize: 18.4 }).fontSize).toBe(18);
    expect(normalizeDanmakuPreferences({ fontSize: null }).fontSize).toBeNull();
  });

  it("偏好写入 localStorage(danmakuPreferences) 后重新读取仍保留行间距与字号", () => {
    const storage = new Map<string, string>();
    const saved = normalizeDanmakuPreferences({
      ...DANMAKU_DEFAULT_PREFERENCES,
      lineSpacing: "loose",
      fontSize: 12,
    });
    storage.set(DANMAKU_PREFERENCES_KEY, JSON.stringify(saved));
    const reloaded = normalizeDanmakuPreferences(
      JSON.parse(storage.get(DANMAKU_PREFERENCES_KEY) ?? "{}"),
    );
    expect(reloaded.lineSpacing).toBe("loose");
    expect(reloaded.fontSize).toBe(12);
    expect(normalizeDanmakuPreferences({ fontSize: null }).fontSize).toBeNull();
  });
});
