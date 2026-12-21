import { describe, expect, it } from "vitest";
import {
  buildVoteOptionMetaLine,
  formatVoteAirDateShort,
} from "../utils/vote-page";

describe("投票卡片单行元信息", () => {
  it("按「开播日期 · 平台 · 题材 / 题材」输出，并过滤年份/平台/地区噪音", () => {
    const line = buildVoteOptionMetaLine({
      airDate: "2027-01-09",
      platform: "TV",
      tags: ["2027年1月", "TV", "日本", "奇幻", "治愈", "漫改"],
    });
    expect(line).toBe("01-09 · TV · 奇幻 / 治愈");
    expect(line).not.toContain("2027年1月");
    expect(line).not.toContain("日本");
  });

  it("元信息不包含票数，票数只由封面角标展示", () => {
    const line = buildVoteOptionMetaLine({
      airDate: "2027-04-01",
      platform: "WEB",
      tags: ["2027年4月", "战斗"],
    });
    expect(line).toBe("04-01 · WEB · 战斗");
    expect(line).not.toMatch(/\d+\s*票/);
  });

  it("缺少日期、平台或题材时保持单行整洁", () => {
    expect(formatVoteAirDateShort(null)).toBe("开播待定");
    expect(formatVoteAirDateShort("2027-01-09")).toBe("01-09");
    expect(buildVoteOptionMetaLine({ airDate: "2027-01-09" })).toBe("01-09");
    expect(buildVoteOptionMetaLine({ platform: "TV" })).toBe(
      "开播待定 · TV"
    );
    expect(
      buildVoteOptionMetaLine({ tags: ["2027年1月", "日本"] })
    ).toBe("开播待定");
  });
});
