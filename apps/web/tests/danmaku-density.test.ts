import { describe, expect, it } from "vitest";
import {
  DANMAKU_DENSITY_CONFIG,
  sampleDanmakuByDensity,
  type DanmakuDensity,
  type DanmakuSampleItem,
} from "../utils/danmaku-density";

function comment(
  time: number,
  text: string,
  mode = 0,
): DanmakuSampleItem {
  return { time, text, mode };
}

describe("sampleDanmakuByDensity 确定性密度抽样", () => {
  it("all 档不抽样，返回全量副本且不修改入参", () => {
    const input = [
      comment(1, "好"),
      comment(1.01, "很长的弹幕内容"),
      comment(1.02, "第二条"),
    ];
    const result = sampleDanmakuByDensity(input, "all");
    expect(result).toEqual(input);
    expect(result).not.toBe(input);
  });

  it("compact 档滚动约 1 条/秒，同一时间窗优先保留有内容的长弹幕", () => {
    const input = [
      comment(100.05, "好"),
      comment(100.2, "让我想到了一个4字游戏"),
      comment(100.8, "666"),
      comment(101.2, "下一窗口的弹幕"),
    ];
    const result = sampleDanmakuByDensity(input, "compact");
    expect(result.map((item) => item.text)).toEqual([
      "让我想到了一个4字游戏",
      "下一窗口的弹幕",
    ]);
  });

  it("balanced 档滚动时间窗约 450ms，比 compact 保留更多", () => {
    const input = Array.from({ length: 30 }, (_, index) =>
      comment(index * 0.3, `第${index}条有内容的弹幕`),
    );
    const compact = sampleDanmakuByDensity(input, "compact");
    const balanced = sampleDanmakuByDensity(input, "balanced");
    expect(DANMAKU_DENSITY_CONFIG.balanced.scrollIntervalMs).toBe(450);
    expect(DANMAKU_DENSITY_CONFIG.compact.scrollIntervalMs).toBe(1000);
    expect(balanced.length).toBeGreaterThan(compact.length);
    expect(balanced.length).toBeLessThanOrEqual(Math.ceil(9 / 0.45));
  });

  it("顶部/底部固定弹幕单独限流，与滚动弹幕互不挤占", () => {
    const input = [
      comment(10.1, "滚动一", 0),
      comment(10.2, "顶部一", 1),
      comment(10.3, "底部一", 2),
      comment(11.0, "顶部二有内容", 1),
      comment(12.6, "顶部三", 1),
    ];
    const result = sampleDanmakuByDensity(input, "compact");
    // 固定弹幕在 0–2.5s 窗口只留内容更好的顶部二，12.6s 窗口留顶部三
    expect(result.filter((item) => item.mode !== 0).map((item) => item.text)).toEqual([
      "顶部二有内容",
      "顶部三",
    ]);
    // 滚动弹幕不受固定弹幕窗口影响
    expect(result.some((item) => item.text === "滚动一")).toBe(true);
  });

  it("对 6671 条真实量级弹幕抽样，balanced 明显低于全量且保持均匀", () => {
    const input = Array.from({ length: 6671 }, (_, index) =>
      comment(
        (1559 * index) / 6670,
        index % 3 === 0 ? "好" : `第${index}条有内容的弹幕`,
        index % 50 === 0 ? 1 : 0,
      ),
    );
    const compact = sampleDanmakuByDensity(input, "compact");
    const balanced = sampleDanmakuByDensity(input, "balanced");
    const all = sampleDanmakuByDensity(input, "all");
    expect(all).toHaveLength(6671);
    // 1559s 滚动窗口 1s 一桶 ≈1560 条；另有 134 条固定弹幕按 2.5s 独立桶全部放行
    expect(compact.length).toBeGreaterThan(1400);
    expect(compact.length).toBeLessThanOrEqual(1560 + 140);
    expect(balanced.length).toBeGreaterThan(compact.length);
    // balanced 滚动约 1560/0.45≈3466 条 + 固定弹幕 134 条
    expect(balanced.length).toBeLessThanOrEqual(3470 + 140);
    expect(balanced.length).toBeLessThan(all.length);
  });

  it("完全确定性：重复调用输出一致，且不依赖随机数", () => {
    const input = [
      comment(2.1, "а"),
      comment(1.8, "较长的一条内容"),
      comment(2.0, "短"),
      comment(2.3, "另一条较长内容"),
      comment(0.4, "开场有内容", 1),
    ];
    for (const density of ["compact", "balanced"] as const) {
      const first = sampleDanmakuByDensity(input, density);
      const second = sampleDanmakuByDensity(input, density);
      expect(second).toEqual(first);
      expect(first.map((item) => item.time)).toEqual(
        [...first].sort((a, b) => a.time - b.time).map((item) => item.time),
      );
    }
    // all 档保留原始输入顺序的全量副本（不重新排序、不引用同一数组）
    const full = sampleDanmakuByDensity(input, "all");
    expect(full).toEqual(input);
    expect(full).not.toBe(input);
  });

  it("纯符号/纯数字短词不会被优先于自然语言弹幕", () => {
    const input = [
      comment(0.1, "！！！！！！", 0),
      comment(0.2, "666666", 0),
      comment(0.9, "好", 0),
    ];
    const result = sampleDanmakuByDensity(input, "compact");
    expect(result.map((item) => item.text)).toEqual(["好"]);
  });
});
