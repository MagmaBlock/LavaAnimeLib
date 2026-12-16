import { describe, expect, it } from "vitest";
import {
  BOUNDARY_MAX_RATIO,
  dampenBoundaryDrag,
  resolveDragOffset,
  resolveSwipeAxis,
  resolveSwipeTargetIndex,
  resolveSwipeVelocity,
  resolveTrackOffset,
  SWIPE_PANEL_GAP,
} from "../utils/follow-swipe";

describe("resolveTrackOffset", () => {
  const width = 343;

  it("默认相邻面板间距 24px，静止时当前面板精确落在视口起点", () => {
    expect(SWIPE_PANEL_GAP).toBe(24);
    expect(resolveTrackOffset(0, width)).toBe(0);
    expect(resolveTrackOffset(1, width)).toBe(-(width + SWIPE_PANEL_GAP));
    expect(resolveTrackOffset(2, width)).toBe(-(2 * (width + SWIPE_PANEL_GAP)));
  });

  it("停在任意 Tab 时当前面板左缘为 0，相邻面板之间保留完整间距", () => {
    const gap = SWIPE_PANEL_GAP;
    for (const active of [0, 1, 2]) {
      const offset = resolveTrackOffset(active, width, gap);
      const activeLeft = active * (width + gap) + offset;
      expect(activeLeft).toBe(0);
      if (active > 0) {
        const previousRight = (active - 1) * (width + gap) + width + offset;
        expect(activeLeft - previousRight).toBe(gap);
      }
      if (active < 2) {
        const nextLeft = (active + 1) * (width + gap) + offset;
        expect(nextLeft).toBe(width + gap);
      }
    }
  });

  it("支持自定义间距、非法参数与越界索引兜底", () => {
    expect(resolveTrackOffset(1, width, 20)).toBe(-(width + 20));
    expect(resolveTrackOffset(1, width, 0)).toBe(-width);
    expect(resolveTrackOffset(1, width, -12)).toBe(-width);
    expect(resolveTrackOffset(-1, width)).toBe(0);
    expect(resolveTrackOffset(Number.NaN, width)).toBe(0);
    expect(resolveTrackOffset(1, 0)).toBe(0);
    expect(resolveTrackOffset(1, -10)).toBe(0);
  });
});

describe("resolveSwipeAxis", () => {
  it("未超过约 10px 时尚未锁定方向", () => {
    expect(resolveSwipeAxis(0, 0)).toBeNull();
    expect(resolveSwipeAxis(8, 0)).toBeNull();
    expect(resolveSwipeAxis(0, -9)).toBeNull();
    expect(resolveSwipeAxis(7, 7)).toBeNull();
    expect(resolveSwipeAxis(10, 0)).toBeNull();
  });

  it("横向位移明显大于纵向（> 1.2 倍）时锁定水平手势", () => {
    expect(resolveSwipeAxis(12, 0)).toBe("horizontal");
    expect(resolveSwipeAxis(-80, 20)).toBe("horizontal");
    expect(resolveSwipeAxis(11, 9)).toBe("horizontal");
    expect(resolveSwipeAxis(120, 99)).toBe("horizontal");
  });

  it("纵向滚动、斜向滑动与非水平主导手势锁定为纵向", () => {
    expect(resolveSwipeAxis(0, 12)).toBe("vertical");
    expect(resolveSwipeAxis(5, -80)).toBe("vertical");
    expect(resolveSwipeAxis(12, 10)).toBe("vertical");
    expect(resolveSwipeAxis(-30, 30)).toBe("vertical");
  });

  it("支持自定义阈值与主导比例", () => {
    expect(resolveSwipeAxis(5, 0, { threshold: 4 })).toBe("horizontal");
    expect(resolveSwipeAxis(13, 9, { dominance: 1.5 })).toBe("vertical");
    expect(resolveSwipeAxis(14, 9, { dominance: 1.5 })).toBe("horizontal");
  });
});

describe("dampenBoundaryDrag", () => {
  it("零位移或非法容器宽度返回 0", () => {
    expect(dampenBoundaryDrag(0, 343)).toBe(0);
    expect(dampenBoundaryDrag(100, 0)).toBe(0);
    expect(dampenBoundaryDrag(100, -10)).toBe(0);
    expect(dampenBoundaryDrag(Number.NaN, 343)).toBe(0);
  });

  it("边界拖拽被明显衰减且方向保持一致", () => {
    const damped = dampenBoundaryDrag(100, 343);
    expect(damped).toBeGreaterThan(0);
    expect(damped).toBeLessThan(100 * 0.25 + 1);
    expect(dampenBoundaryDrag(-100, 343)).toBeCloseTo(-damped, 6);
  });

  it("位移越大衰减越明显但绝不超过最大位移", () => {
    const width = 343;
    const maxOffset = width * BOUNDARY_MAX_RATIO;
    const small = dampenBoundaryDrag(40, width);
    const medium = dampenBoundaryDrag(160, width);
    const large = dampenBoundaryDrag(2000, width);
    const huge = dampenBoundaryDrag(100000, width);
    expect(medium).toBeGreaterThan(small);
    expect(large).toBeGreaterThan(medium);
    expect(large).toBeLessThan(maxOffset);
    expect(huge).toBeLessThanOrEqual(maxOffset);
    expect(large).toBeGreaterThan(maxOffset * 0.99);
  });
});

describe("resolveDragOffset", () => {
  const width = 343;

  it("中间 Tab 左右拖动 1:1 跟手且不超过一屏", () => {
    expect(resolveDragOffset(-120, 1, 3, width)).toBe(-120);
    expect(resolveDragOffset(120, 1, 3, width)).toBe(120);
    expect(resolveDragOffset(-999, 1, 3, width)).toBe(-width);
    expect(resolveDragOffset(999, 1, 3, width)).toBe(width);
  });

  it("首个 Tab 向右拖施加阻尼，向左拖正常跟手", () => {
    const overdrag = resolveDragOffset(160, 0, 3, width);
    expect(overdrag).toBeGreaterThan(0);
    expect(overdrag).toBeLessThan(160);
    expect(overdrag).toBeLessThanOrEqual(width * BOUNDARY_MAX_RATIO);
    expect(resolveDragOffset(-120, 0, 3, width)).toBe(-120);
  });

  it("最后一个 Tab 向左拖施加阻尼，向右拖正常跟手", () => {
    const overdrag = resolveDragOffset(-160, 2, 3, width);
    expect(overdrag).toBeLessThan(0);
    expect(overdrag).toBeGreaterThan(-160);
    expect(Math.abs(overdrag)).toBeLessThanOrEqual(width * BOUNDARY_MAX_RATIO);
    expect(resolveDragOffset(120, 2, 3, width)).toBe(120);
  });

  it("边界大量拖拽永不越界", () => {
    expect(Math.abs(resolveDragOffset(100000, 0, 3, width))).toBeLessThan(width);
    expect(Math.abs(resolveDragOffset(-100000, 2, 3, width))).toBeLessThan(width);
    expect(resolveDragOffset(0, 1, 3, width)).toBe(0);
    expect(resolveDragOffset(100, 1, 3, 0)).toBe(0);
  });

  it("单个 Tab 时双向都按阻尼处理", () => {
    expect(resolveDragOffset(100, 0, 1, width)).toBeLessThan(100);
    expect(resolveDragOffset(-100, 0, 1, width)).toBeGreaterThan(-100);
  });
});

describe("resolveSwipeVelocity", () => {
  it("根据最近时间窗口内的位移计算速度", () => {
    const samples = [
      { x: 200, t: 0 },
      { x: 170, t: 16 },
      { x: 140, t: 32 },
      { x: 100, t: 50 },
    ];
    expect(resolveSwipeVelocity(samples, 50)).toBeCloseTo(-100 / 50, 6);
  });

  it("只统计最近窗口内的移动，忽略很早之前的缓慢拖动", () => {
    const samples = [
      { x: 300, t: 0 },
      { x: 290, t: 200 },
      { x: 280, t: 216 },
      { x: 270, t: 232 },
    ];
    expect(resolveSwipeVelocity(samples, 232)).toBeCloseTo(-20 / 32, 6);
  });

  it("松手前长时间停顿则速度归零", () => {
    const samples = [
      { x: 200, t: 0 },
      { x: 100, t: 60 },
    ];
    expect(resolveSwipeVelocity(samples, 200)).toBe(0);
  });

  it("样本不足或时间差为 0 时返回 0", () => {
    expect(resolveSwipeVelocity([], 0)).toBe(0);
    expect(resolveSwipeVelocity([{ x: 0, t: 0 }], 10)).toBe(0);
    expect(
      resolveSwipeVelocity(
        [
          { x: 0, t: 10 },
          { x: 20, t: 10 },
        ],
        10,
      ),
    ).toBe(0);
  });
});

describe("resolveSwipeTargetIndex", () => {
  const width = 343;

  it("位移未达 22% 且速度不足时回弹到当前 Tab", () => {
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -60,
        velocity: -0.1,
        containerWidth: width,
      }),
    ).toBe(1);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: 60,
        velocity: 0.2,
        containerWidth: width,
      }),
    ).toBe(1);
  });

  it("位移达到容器宽度 22% 时切换到相邻 Tab", () => {
    const threshold = width * 0.22;
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -(threshold + 1),
        velocity: 0,
        containerWidth: width,
      }),
    ).toBe(2);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: threshold + 1,
        velocity: 0,
        containerWidth: width,
      }),
    ).toBe(0);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -(threshold - 1),
        velocity: 0,
        containerWidth: width,
      }),
    ).toBe(1);
  });

  it("快速轻甩达到速度阈值且位移 >= 24px 时切换", () => {
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -30,
        velocity: -0.5,
        containerWidth: width,
      }),
    ).toBe(2);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: 30,
        velocity: 0.35,
        containerWidth: width,
      }),
    ).toBe(0);
  });

  it("轻甩位移不足 24px、速度不足或方向相反时不切换", () => {
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -23,
        velocity: -2,
        containerWidth: width,
      }),
    ).toBe(1);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -30,
        velocity: -0.34,
        containerWidth: width,
      }),
    ).toBe(1);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -30,
        velocity: 0.8,
        containerWidth: width,
      }),
    ).toBe(1);
  });

  it("首尾边界提交时索引被钳制，不越界", () => {
    expect(
      resolveSwipeTargetIndex({
        index: 0,
        tabCount: 3,
        offset: 200,
        velocity: 1,
        containerWidth: width,
      }),
    ).toBe(0);
    expect(
      resolveSwipeTargetIndex({
        index: 2,
        tabCount: 3,
        offset: -200,
        velocity: -1,
        containerWidth: width,
      }),
    ).toBe(2);
  });

  it("零位移、单 Tab 或容器宽度未知时保持当前 Tab", () => {
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: 0,
        velocity: -1,
        containerWidth: width,
      }),
    ).toBe(1);
    expect(
      resolveSwipeTargetIndex({
        index: 0,
        tabCount: 1,
        offset: -100,
        velocity: -1,
        containerWidth: width,
      }),
    ).toBe(0);
    expect(
      resolveSwipeTargetIndex({
        index: 1,
        tabCount: 3,
        offset: -100,
        velocity: 0,
        containerWidth: 0,
      }),
    ).toBe(1);
  });
});
