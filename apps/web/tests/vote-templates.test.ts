import { describe, expect, it } from "vitest";
import {
  buildStandardVoteDescription,
  buildVoteGuideLinks,
  extractVoteGenreTags,
  filterVoteDisplayTags,
  formatBeijingVoteDeadline,
  isVoteNoiseTag,
} from "@lavaanime/shared";

describe("季度投票模板", () => {
  it("按北京时间格式化截止时间，跨 UTC 日期不偏移", () => {
    expect(formatBeijingVoteDeadline("2027-01-04T16:00:00.000Z")).toBe(
      "2027年1月5日 00:00"
    );
    expect(formatBeijingVoteDeadline("2027-01-05T01:09:00.000Z")).toBe(
      "2027年1月5日 09:09"
    );
    expect(formatBeijingVoteDeadline("bad-value")).toBe("—");
  });

  it("生成完整标准说明，包含候选、计划、排序、最多可选与截止时间", () => {
    const text = buildStandardVoteDescription({
      seasonYear: 2027,
      seasonMonth: 1,
      visibleOptionCount: 83,
      plannedCount: 30,
      maxVotes: 10,
      endTime: "2027-01-04T16:00:00.000Z",
    });
    expect(text).toContain(
      "本投票用于收集大家对 2027年1月冬季新番的观看计划"
    );
    expect(text).toContain("本问卷仅包含番剧库接受的作品类型。");
    expect(text).toContain("本季候选共 83 部");
    expect(text).toContain("番剧库计划收录约 30 部。");
    expect(text).toContain("选项按照番剧理论开播时间排序。");
    expect(text).toContain("部分番剧可能因介质等原因无法或延迟收录。");
    expect(text).toContain("您至多可选 10 个。");
    expect(text).toContain("在截止时间（北京时间2027年1月5日 00:00）前，问卷可修改。");
  });

  it("尚未导入候选或未设置计划数时给出合理的动态文案", () => {
    const text = buildStandardVoteDescription({
      seasonYear: 2027,
      seasonMonth: 4,
      visibleOptionCount: 0,
      plannedCount: null,
      maxVotes: 5,
      endTime: "2027-04-04T16:00:00.000Z",
    });
    expect(text).toContain("2027年4月春季新番");
    expect(text).toContain("本季候选正在整理中。");
    expect(text).not.toContain("0 部");
    expect(text).not.toContain("计划收录约");
    expect(text).toContain("您至多可选 5 个。");
    expect(text).toContain("北京时间2027年4月5日 00:00");
  });

  it("生成 5 条常用导视链接，季度参数与 URL 编码正确", () => {
    const links = buildVoteGuideLinks(2027, 1);
    expect(links).toHaveLength(5);
    expect(links.map((link) => link.url)).toEqual([
      "https://bgm.tv/anime/browser/airtime/2027-1",
      "https://xf.hmacg.cn/xfb.php?t=202701",
      "https://yuc.wiki/202701/",
      "https://search.bilibili.com/all?keyword=2027%E5%B9%B41%E6%9C%88%E6%96%B0%E7%95%AAPV%20%E5%A4%8F%E6%97%A5%E5%B9%BB%E5%90%AC",
      "https://search.bilibili.com/all?keyword=2027%E5%B9%B41%E6%9C%88%E6%96%B0%E7%95%AA%E5%AF%BC%E8%A7%86",
    ]);
    expect(links[0].title).toContain("Bangumi 番组计划");
    expect(links[1].title).toContain("byHazx.");
    expect(links[2].title).toContain("YuC's AnimeList");
    expect(links[3].title).toContain("夏日幻听 MCE");
    expect(links[4].title).toContain("哔哩哔哩");
  });
});

describe("投票标签降噪", () => {
  it("过滤年份月份、平台与地区噪音，保留题材与原作类型", () => {
    const tags = [
      "2027年1月",
      "2026年",
      "2026年10月新番",
      "TV",
      "WEB",
      "OVA",
      "剧场版",
      "日本",
      "中国",
      "奇幻",
      "战斗",
      "漫改",
      "轻改",
      "原创",
      "TV",
    ];
    expect(filterVoteDisplayTags(tags)).toEqual([
      "奇幻",
      "战斗",
      "漫改",
      "轻改",
      "原创",
    ]);
    expect(filterVoteDisplayTags(tags, 2)).toEqual(["奇幻", "战斗"]);
    expect(filterVoteDisplayTags(tags, 0)).toEqual([]);
    expect(isVoteNoiseTag("2027年1月")).toBe(true);
    expect(isVoteNoiseTag("TVA")).toBe(true);
    expect(isVoteNoiseTag("剧场版")).toBe(true);
    expect(isVoteNoiseTag("日本")).toBe(true);
    expect(isVoteNoiseTag("奇幻")).toBe(false);
    expect(isVoteNoiseTag("小说改")).toBe(false);
  });

  it("快捷题材只统计降噪后的标签", () => {
    const options = [
      { tags: ["2027年1月", "TV", "日本", "奇幻", "战斗"] },
      { tags: ["2027年1月", "TV", "奇幻", "日常"] },
      { tags: ["WEB", "原创", "战斗"] },
    ];
    expect(extractVoteGenreTags(options, 3)).toEqual(["奇幻", "战斗", "日常"]);
    expect(extractVoteGenreTags(options, 5)).not.toContain("TV");
    expect(extractVoteGenreTags(options, 5)).not.toContain("2027年1月");
    expect(extractVoteGenreTags(options, 5)).not.toContain("日本");
  });
});
