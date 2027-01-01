import { describe, it, expect } from "vitest";
import {
  normalizeEpisodeNumber,
  normalizeAbsoluteNumber,
  denormalizeEpisodeNumber,
  normalizeStructuredEpisodes,
  resolveEpisodeNumber,
  resolveFileEpisode,
} from "../../common/tools/episode-normalize.js";
import type { StructuredEpisode } from "@lavaanime/shared";

describe("normalizeEpisodeNumber (字串版)", () => {
  it("start<=1 或 null 时原样返回", () => {
    expect(normalizeEpisodeNumber("01", null)).toBe("01");
    expect(normalizeEpisodeNumber("13", 1)).toBe("13");
    expect(normalizeEpisodeNumber("13", undefined)).toBe("13");
  });

  it("低于 start 的正整数被上推", () => {
    expect(normalizeEpisodeNumber("01", 13)).toBe("13");
    expect(normalizeEpisodeNumber("12", 13)).toBe("24");
    expect(normalizeEpisodeNumber("08", 13)).toBe("20");
  });

  it(">= start 的编号不变", () => {
    expect(normalizeEpisodeNumber("13", 13)).toBe("13");
    expect(normalizeEpisodeNumber("25", 25)).toBe("25");
    expect(normalizeEpisodeNumber("48", 25)).toBe("48");
  });

  it("支持小数集数, 整数部分上推, 小数部分保留", () => {
    expect(normalizeEpisodeNumber("0.5", 13)).toBe("0.5"); // int <1 不归一化
    expect(normalizeEpisodeNumber("1.5", 13)).toBe("13.5");
    expect(normalizeEpisodeNumber("12.5", 13)).toBe("24.5");
    expect(normalizeEpisodeNumber("13.5", 13)).toBe("13.5");
  });

  it("非数字形态原样返回", () => {
    expect(normalizeEpisodeNumber("SP1", 13)).toBe("SP1");
    expect(normalizeEpisodeNumber("OVA", 13)).toBe("OVA");
    expect(normalizeEpisodeNumber("", 13)).toBe("");
    expect(normalizeEpisodeNumber(undefined, 13)).toBeUndefined();
    expect(normalizeEpisodeNumber(null, 13)).toBeUndefined();
  });

  it("数值传入也支持", () => {
    expect(normalizeEpisodeNumber(1, 13)).toBe("13");
    expect(normalizeEpisodeNumber(13, 13)).toBe("13");
    expect(normalizeEpisodeNumber(25, null)).toBe("25");
  });
});

describe("resolveEpisodeNumber（双编号 A/B + episode_start S）", () => {
  it("A == B：只有一种编号，按单编号规则处理", () => {
    expect(resolveEpisodeNumber("5/5", 49)).toEqual({
      episode: "53",
      uncertain: false,
    });
    expect(resolveEpisodeNumber("53/53", 49)).toEqual({
      episode: "53",
      uncertain: false,
    });
    expect(resolveEpisodeNumber("5/5", null)).toEqual({
      episode: "5",
      uncertain: false,
    });
  });

  it("B = A + S - 1：A 是本季集号、B 是绝对集号，取 B", () => {
    expect(resolveEpisodeNumber("5/53", 49)).toEqual({
      episode: "53",
      uncertain: false,
    });
    expect(resolveEpisodeNumber("7/55", 49)).toEqual({
      episode: "55",
      uncertain: false,
    });
  });

  it("A = B + S - 1：B 是本季集号、A 是绝对集号，取 A", () => {
    expect(resolveEpisodeNumber("53/5", 49)).toEqual({
      episode: "53",
      uncertain: false,
    });
    expect(resolveEpisodeNumber("55/7", 49)).toEqual({
      episode: "55",
      uncertain: false,
    });
  });

  it("关系都不满足：不猜，按单编号处理 A 并标记不确定", () => {
    expect(resolveEpisodeNumber("12/24", 49)).toEqual({
      episode: "60",
      uncertain: true,
    });
    expect(resolveEpisodeNumber("0/53", 49)).toEqual({
      episode: undefined,
      uncertain: true,
    });
  });

  it("S 未知（null / <=1）：不猜，按 A 的无偏移单编号处理并标记不确定", () => {
    expect(resolveEpisodeNumber("5/53", null)).toEqual({
      episode: "5",
      uncertain: true,
    });
    expect(resolveEpisodeNumber("5/53", 1)).toEqual({
      episode: "5",
      uncertain: true,
    });
    expect(resolveEpisodeNumber("5/53", 0)).toEqual({
      episode: "5",
      uncertain: true,
    });
    expect(resolveEpisodeNumber("5/5", null)).toEqual({
      episode: "5",
      uncertain: false,
    });
  });

  it("单编号与无法解析的形态保持原规则", () => {
    expect(resolveEpisodeNumber("01", 49)).toEqual({
      episode: "49",
      uncertain: false,
    });
    expect(resolveEpisodeNumber("SP1", 49)).toEqual({
      episode: "SP1",
      uncertain: false,
    });
    expect(resolveEpisodeNumber(undefined, 49)).toEqual({
      episode: undefined,
      uncertain: false,
    });
  });
});

describe("normalizeAbsoluteNumber (数值版)", () => {
  it("start<=1 无偏移", () => {
    expect(normalizeAbsoluteNumber(5, 1)).toBe(5);
    expect(normalizeAbsoluteNumber(5, null)).toBe(5);
  });
  it("正整数低段上推", () => {
    expect(normalizeAbsoluteNumber(1, 13)).toBe(13);
    expect(normalizeAbsoluteNumber(12, 13)).toBe(24);
  });
  it(">=start 与无法解析的值不变", () => {
    expect(normalizeAbsoluteNumber(13, 13)).toBe(13);
    expect(normalizeAbsoluteNumber(0.5, 13)).toBe(0.5);
    expect(normalizeAbsoluteNumber(Number.NaN, 13)).toBeNaN();
  });
});

describe("normalizeStructuredEpisodes", () => {
  const eps: StructuredEpisode[] = [
    { id: 1, type: 0, sort: 1 },
    { id: 2, type: 0, sort: 12 },
    { id: 3, type: 0, sort: 25 },
    { id: 4, type: 1, sort: 0.5 }, // SP 不归一化
    { id: 5, type: 2, sort: 13.5 }, // OP 不归一化
  ];
  it("start<=1 时整表不变", () => {
    expect(normalizeStructuredEpisodes(eps, 1)).toEqual(eps);
    expect(normalizeStructuredEpisodes(eps, null)).toEqual(eps);
  });
  it("只归一化本篇 type=0, SP/OP/ED 不变", () => {
    const out = normalizeStructuredEpisodes(eps, 13);
    expect(out[0].sort).toBe(13); // 1 -> 13
    expect(out[1].sort).toBe(24); // 12 -> 24
    expect(out[2].sort).toBe(25); // 25 不变
    expect(out[3].sort).toBe(0.5); // SP 不变
    expect(out[4].sort).toBe(13.5); // OP 不变
  });
});

describe("resolveFileEpisode", () => {
  it("有原始集数则归一化", () => {
    expect(
      resolveFileEpisode("01", "video", { episode_start: 13, eps: 24 })
    ).toEqual({ episode: "13", uncertain: false });
    expect(
      resolveFileEpisode("13", "video", { episode_start: 13, eps: 24 })
    ).toEqual({ episode: "13", uncertain: false });
  });
  it("双编号按 A/B/S 规则取数", () => {
    expect(
      resolveFileEpisode("5/53", "video", { episode_start: 49, eps: 24 })
    ).toEqual({ episode: "53", uncertain: false });
    expect(
      resolveFileEpisode("7/55", "video", { episode_start: 49, eps: 24 })
    ).toEqual({ episode: "55", uncertain: false });
    expect(
      resolveFileEpisode("12/24", "video", { episode_start: 49, eps: 24 })
    ).toEqual({ episode: "60", uncertain: true });
    expect(
      resolveFileEpisode("5/53", "video", { episode_start: null, eps: 24 })
    ).toEqual({ episode: "5", uncertain: true });
  });
  it("无集数 + eps==1 + video: 归并到唯一按钮", () => {
    expect(
      resolveFileEpisode("", "video", { episode_start: null, eps: 1 })
    ).toEqual({ episode: "01", uncertain: false });
    expect(
      resolveFileEpisode(undefined, "video", { episode_start: 25, eps: 1 })
    ).toEqual({ episode: "25", uncertain: false });
  });
  it("无集数 + eps!=1: 仍归为无集数", () => {
    expect(
      resolveFileEpisode("", "video", { episode_start: 13, eps: 24 })
    ).toEqual({ episode: undefined, uncertain: false });
    expect(
      resolveFileEpisode(undefined, "video", { episode_start: 13, eps: null })
    ).toEqual({ episode: undefined, uncertain: false });
  });
  it("无集数 + 非视频不归并", () => {
    expect(
      resolveFileEpisode("", "music", { episode_start: 1, eps: 1 })
    ).toEqual({ episode: undefined, uncertain: false });
  });
});

describe("denormalizeEpisodeNumber（绝对编号 → 季内编号）", () => {
  it("start <= 1 或 null 时原样返回", () => {
    expect(denormalizeEpisodeNumber("13", 1)).toBe("13");
    expect(denormalizeEpisodeNumber("13", null)).toBe("13");
    expect(denormalizeEpisodeNumber("13", undefined)).toBe("13");
    expect(denormalizeEpisodeNumber("01", 0)).toBe("01");
  });

  it(">= start 的绝对编号回退到季内编号", () => {
    expect(denormalizeEpisodeNumber("13", 13)).toBe("1");
    expect(denormalizeEpisodeNumber(13, 13)).toBe("1");
    expect(denormalizeEpisodeNumber("24", 13)).toBe("12");
    expect(denormalizeEpisodeNumber("49", 49)).toBe("1");
    expect(denormalizeEpisodeNumber("53", 49)).toBe("5");
  });

  it("低于 start 的正整数原样保留", () => {
    expect(denormalizeEpisodeNumber("1", 13)).toBe("1");
    expect(denormalizeEpisodeNumber("12", 13)).toBe("12");
  });

  it("小数编号保留小数部分", () => {
    expect(denormalizeEpisodeNumber("13.5", 13)).toBe("1.5");
    expect(denormalizeEpisodeNumber("24.5", 13)).toBe("12.5");
    expect(denormalizeEpisodeNumber("1.5", 13)).toBe("1.5");
  });

  it("非数字形态与空值原样返回", () => {
    expect(denormalizeEpisodeNumber("SP1", 13)).toBe("SP1");
    expect(denormalizeEpisodeNumber("OVA", 13)).toBe("OVA");
    expect(denormalizeEpisodeNumber("", 13)).toBe("");
    expect(denormalizeEpisodeNumber(null, 13)).toBeUndefined();
    expect(denormalizeEpisodeNumber(undefined, 13)).toBeUndefined();
  });
});
