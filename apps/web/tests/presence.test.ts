import { describe, it, expect } from "vitest";
import {
  buildChartGeometry,
  extrapolateProgress,
  formatClock,
  indexFromRatio,
  niceMaxValue,
  pickLabelIndices,
  relativeTimeLabel,
  statusMeta,
  toAreaPath,
  toPolylinePoints,
} from "../utils/presence";

const NOW = new Date("2026-12-14T10:00:00.000Z").getTime();

describe("formatClock", () => {
  it("格式化分秒与时分秒", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(754)).toBe("12:34");
    expect(formatClock(3725)).toBe("1:02:05");
  });

  it("非法值返回占位符", () => {
    expect(formatClock(null)).toBe("--:--");
    expect(formatClock(undefined)).toBe("--:--");
    expect(formatClock(-1)).toBe("--:--");
    expect(formatClock(Number.NaN)).toBe("--:--");
  });
});

describe("extrapolateProgress", () => {
  it("播放中按距上次心跳的秒数外推", () => {
    const result = extrapolateProgress({
      currentTime: 100,
      duration: 1000,
      playing: true,
      lastSeenAt: new Date(NOW - 5_000).toISOString(),
      now: NOW,
    });

    expect(result.currentTime).toBe(105);
    expect(result.percent).toBeCloseTo(10.5, 5);
  });

  it("暂停时不外推", () => {
    const result = extrapolateProgress({
      currentTime: 100,
      duration: 1000,
      playing: false,
      lastSeenAt: new Date(NOW - 60_000).toISOString(),
      now: NOW,
    });

    expect(result.currentTime).toBe(100);
    expect(result.percent).toBeCloseTo(10, 5);
  });

  it("外推不会超过总时长", () => {
    const result = extrapolateProgress({
      currentTime: 990,
      duration: 1000,
      playing: true,
      lastSeenAt: new Date(NOW - 60_000).toISOString(),
      now: NOW,
    });

    expect(result.currentTime).toBe(1000);
    expect(result.percent).toBe(100);
  });

  it("没有进度或时长时返回安全值", () => {
    expect(
      extrapolateProgress({
        currentTime: null,
        duration: 1000,
        playing: true,
        lastSeenAt: new Date(NOW).toISOString(),
        now: NOW,
      })
    ).toEqual({ currentTime: null, percent: 0 });

    expect(
      extrapolateProgress({
        currentTime: 10,
        duration: null,
        playing: true,
        lastSeenAt: new Date(NOW).toISOString(),
        now: NOW,
      })
    ).toEqual({ currentTime: 10, percent: 0 });
  });
});

describe("statusMeta", () => {
  it("三种状态都有中文标签与 Naive 类型", () => {
    expect(statusMeta("playing")).toEqual({ label: "播放中", type: "success" });
    expect(statusMeta("paused")).toEqual({ label: "暂停中", type: "warning" });
    expect(statusMeta("browsing")).toEqual({ label: "浏览中", type: "default" });
  });
});

describe("relativeTimeLabel", () => {
  it("按时间差给出中文文案", () => {
    expect(relativeTimeLabel(new Date(NOW - 2_000).toISOString(), NOW)).toBe("刚刚");
    expect(relativeTimeLabel(new Date(NOW - 30_000).toISOString(), NOW)).toBe("30 秒前");
    expect(relativeTimeLabel(new Date(NOW - 5 * 60_000).toISOString(), NOW)).toBe("5 分钟前");
    expect(relativeTimeLabel(new Date(NOW - 2 * 3600_000).toISOString(), NOW)).toMatch(
      /^\d{2}:\d{2}$/
    );
  });
});

describe("niceMaxValue", () => {
  it("把最大值向上取整到 1/1.5/2/3/5×10ⁿ", () => {
    expect(niceMaxValue(0)).toBe(1);
    expect(niceMaxValue(-5)).toBe(1);
    expect(niceMaxValue(7)).toBe(10);
    expect(niceMaxValue(13)).toBe(15);
    expect(niceMaxValue(42)).toBe(50);
    expect(niceMaxValue(100)).toBe(100);
    expect(niceMaxValue(110)).toBe(150);
    expect(niceMaxValue(230)).toBe(300);
  });
});

describe("buildChartGeometry", () => {
  it("0 个点返回空数组", () => {
    expect(buildChartGeometry([], 100, 50, 10)).toEqual([]);
  });

  it("1 个点复制成一条横线，避免除零", () => {
    const points = buildChartGeometry([5], 100, 50, 10);
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ x: 0, y: 25, value: 5 });
    expect(points[1]).toMatchObject({ x: 100, y: 25, value: 5 });
  });

  it("多点按比例分布，且不会出现 NaN", () => {
    const points = buildChartGeometry([0, 5, 10], 100, 50, 10, 5);

    expect(points).toHaveLength(3);
    expect(points.map((point) => point.x)).toEqual([0, 50, 100]);
    expect(points.map((point) => point.y)).toEqual([45, 25, 5]);
    for (const point of points) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
  });

  it("maxValue 为 0 时用 1 兜底", () => {
    const points = buildChartGeometry([0, 0], 100, 50, 0);
    expect(points.every((point) => Number.isFinite(point.y))).toBe(true);
    expect(points.every((point) => point.y === 50)).toBe(true);
  });
});

describe("折线与面积路径", () => {
  it("生成合法的 polyline 与闭合 area path", () => {
    const points = buildChartGeometry([1, 3, 2], 300, 100, 4);
    expect(toPolylinePoints(points)).toBe("0.00,75.00 150.00,25.00 300.00,50.00");
    expect(toAreaPath(points, 300, 100)).toBe(
      "M0.00,75.00 L150.00,25.00 L300.00,50.00 L300,100 L0,100 Z"
    );
  });

  it("空数组返回空字符串", () => {
    expect(toPolylinePoints([])).toBe("");
    expect(toAreaPath([], 300, 100)).toBe("");
  });
});

describe("indexFromRatio", () => {
  it("按比例取最近点并做边界裁剪", () => {
    expect(indexFromRatio(0, 0)).toBe(-1);
    expect(indexFromRatio(0, 5)).toBe(0);
    expect(indexFromRatio(0.5, 5)).toBe(2);
    expect(indexFromRatio(1, 5)).toBe(4);
    expect(indexFromRatio(-1, 5)).toBe(0);
    expect(indexFromRatio(2, 5)).toBe(4);
  });
});

describe("pickLabelIndices", () => {
  it("等距挑选时间标签下标", () => {
    expect(pickLabelIndices(0)).toEqual([]);
    expect(pickLabelIndices(1)).toEqual([0]);
    expect(pickLabelIndices(10, 5)).toEqual([0, 2, 5, 7, 9]);
  });
});
