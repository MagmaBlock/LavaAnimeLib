import { describe, it, expect } from "vitest";
import {
  AnimeIdentityValidationError,
  buildAnimeGroupKey,
  buildAnimeIdentityKey,
  deriveAnimeFieldsFromName,
  normalizeAnimeBgmid,
  parseAnimeDirectory,
  validateAnimeYear,
} from "../../common/tools/anime-identity.js";

describe("anime identity", () => {
  it("parseAnimeDirectory 应解析目录并剥离技术标记", () => {
    expect(parseAnimeDirectory("/2026年/7月夏/番剧名 [BDRip] 123456")).toEqual({
      path: "/2026年/7月夏/番剧名 [BDRip] 123456",
      year: "2026年",
      type: "7月夏",
      name: "番剧名 [BDRip] 123456",
      bgmid: "123456",
      title: "番剧名",
      nsfw: 0,
    });
  });

  it("identity key 应把 2026 与 2026年 视为同一年", () => {
    expect(buildAnimeIdentityKey("2026年", "7月夏", "番剧名 123456")).toBe(
      buildAnimeIdentityKey("2026", "7月夏", "番剧名 123456"),
    );
    expect(buildAnimeGroupKey("2026年", "7月夏")).toBe(
      buildAnimeGroupKey("2026", "7月夏"),
    );
  });

  it("deriveAnimeFieldsFromName 应允许非目录名并推导 title/nsfw", () => {
    expect(deriveAnimeFieldsFromName("测试番剧 [NSFW] 123")).toEqual({
      bgmid: "123",
      title: "测试番剧",
      nsfw: 1,
    });
    expect(deriveAnimeFieldsFromName("没有数字的标题")).toEqual({
      bgmid: null,
      title: "没有数字的标题",
      nsfw: 0,
    });
  });

  it("bgmid 只接受纯数字或空值", () => {
    expect(normalizeAnimeBgmid("000000")).toBe("000000");
    expect(normalizeAnimeBgmid("")).toBeNull();
    expect(normalizeAnimeBgmid(undefined)).toBeUndefined();
    expect(() => normalizeAnimeBgmid("abc")).toThrow(AnimeIdentityValidationError);
  });

  it("year 只接受四位年份（可带年）", () => {
    expect(validateAnimeYear("2026年")).toBe("2026年");
    expect(validateAnimeYear("2026")).toBe("2026");
    expect(() => validateAnimeYear("26")).toThrow(AnimeIdentityValidationError);
    expect(() => validateAnimeYear("2026春")).toThrow(AnimeIdentityValidationError);
  });
});
