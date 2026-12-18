import { describe, expect, it } from "vitest";
import {
  episodeNumbersMatch,
  normalizeWebEpisodeNumber,
} from "../utils/episode-number";

describe("前端集号归一化 normalizeWebEpisodeNumber", () => {
  it("episode_start 缺失或 <= 1 时保持原集号", () => {
    expect(normalizeWebEpisodeNumber("1", null)).toBe("1");
    expect(normalizeWebEpisodeNumber("01", 1)).toBe("01");
    expect(normalizeWebEpisodeNumber(12, undefined)).toBe("12");
    expect(normalizeWebEpisodeNumber("12.5", 1)).toBe("12.5");
  });

  it("episode_start > 1 时把季内集号映射到绝对集号空间", () => {
    expect(normalizeWebEpisodeNumber("1", 13)).toBe("13");
    expect(normalizeWebEpisodeNumber("01", 13)).toBe("13");
    expect(normalizeWebEpisodeNumber("2", 13)).toBe("14");
    expect(normalizeWebEpisodeNumber("2.5", 13)).toBe("14.5");
    expect(normalizeWebEpisodeNumber("13", 13)).toBe("13");
    expect(normalizeWebEpisodeNumber("14", 13)).toBe("14");
    expect(normalizeWebEpisodeNumber(13, 13)).toBe("13");
  });

  it("双编号 5/53 + episode_start=49 映射为 53，反向 53/5 同理", () => {
    expect(normalizeWebEpisodeNumber("5/53", 49)).toBe("53");
    expect(normalizeWebEpisodeNumber("53/5", 49)).toBe("53");
    expect(normalizeWebEpisodeNumber("5/5", 5)).toBe("5");
    expect(normalizeWebEpisodeNumber("05/53", 49)).toBe("53");
  });

  it("双编号不符合推导规则时回退前一个编号归一化", () => {
    expect(normalizeWebEpisodeNumber("2/9", 13)).toBe("14");
  });

  it("非正片 / 非数字 / 空值返回原值或 null", () => {
    expect(normalizeWebEpisodeNumber("SP1", 13)).toBe("SP1");
    expect(normalizeWebEpisodeNumber("特别篇", 13)).toBe("特别篇");
    expect(normalizeWebEpisodeNumber(null, 13)).toBeNull();
    expect(normalizeWebEpisodeNumber(undefined, 13)).toBeNull();
    expect(normalizeWebEpisodeNumber("", 13)).toBeNull();
    expect(normalizeWebEpisodeNumber("   ", 13)).toBeNull();
    expect(normalizeWebEpisodeNumber("0/0", 13)).toBeNull();
  });
});

describe("观看历史集号匹配 episodeNumbersMatch", () => {
  it("兼容前导零与数值相等", () => {
    expect(episodeNumbersMatch("01", "1", 1)).toBe(true);
    expect(episodeNumbersMatch("1", "01", null)).toBe(true);
    expect(episodeNumbersMatch(" 2 ", "2", undefined)).toBe(true);
  });

  it("兼容 episode_start > 1 的跨季番断点续播匹配", () => {
    expect(episodeNumbersMatch("1", "13", 13)).toBe(true);
    expect(episodeNumbersMatch("01", "13", 13)).toBe(true);
    expect(episodeNumbersMatch("2", "14", 13)).toBe(true);
    expect(episodeNumbersMatch("13", "1", 13)).toBe(true);
    expect(episodeNumbersMatch("14", "2", 13)).toBe(true);
    expect(episodeNumbersMatch("2", "13", 13)).toBe(false);
    expect(episodeNumbersMatch("3", "14", 13)).toBe(false);
  });

  it("兼容双编号历史记录", () => {
    expect(episodeNumbersMatch("5/53", "53", 49)).toBe(true);
    expect(episodeNumbersMatch("5/53", "5", 49)).toBe(true);
    expect(episodeNumbersMatch("5/53", "52", 49)).toBe(false);
  });

  it("特典与非正片只有原样相等才匹配", () => {
    expect(episodeNumbersMatch("SP1", "SP1", 13)).toBe(true);
    expect(episodeNumbersMatch("SP1", "13", 13)).toBe(false);
  });

  it("空值安全返回 false", () => {
    expect(episodeNumbersMatch(null, "1", 1)).toBe(false);
    expect(episodeNumbersMatch("1", undefined, 1)).toBe(false);
    expect(episodeNumbersMatch("", "1", 1)).toBe(false);
    expect(episodeNumbersMatch("1", "  ", 1)).toBe(false);
  });
});