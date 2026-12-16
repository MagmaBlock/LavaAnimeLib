import { describe, expect, it } from "vitest";
import type { AiringScheduleData, AiringScheduleItem } from "@lavaanime/shared";
import {
  buildBangumiUrl,
  filterScheduleItems,
  formatDateLabel,
  formatEpisodeLabel,
  formatRating,
  getDayByWeekday,
  getDefaultWeekday,
  sortScheduleItems,
  weekdayLabel,
} from "../utils/airing-schedule";

function makeItem(overrides: Partial<AiringScheduleItem> = {}): AiringScheduleItem {
  return {
    bgmid: 1000,
    animeId: 1,
    inSite: true,
    name: "测试番剧",
    originalName: null,
    poster: null,
    ratingScore: 7,
    ratingRank: null,
    weekday: 4,
    airDate: null,
    airTime: null,
    latestEpisode: null,
    latestUpdatedAt: null,
    updatedToday: false,
    isFollowed: false,
    followStatus: null,
    bangumiUrl: null,
    ...overrides,
  };
}

function makeData(overrides: Partial<AiringScheduleData> = {}): AiringScheduleData {
  return {
    generatedAt: "2026-12-17T04:00:00.000Z",
    timezone: "Asia/Shanghai",
    today: "2026-12-17",
    season: { year: "2026年", type: "10月秋" },
    stale: false,
    source: "bangumi",
    days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
      weekday: weekday as 1 | 2 | 3 | 4 | 5 | 6 | 7,
      label: weekdayLabel(weekday),
      date: `2026-12-${13 + weekday}`,
      isToday: weekday === 4,
      items: [],
    })),
    unscheduled: [],
    ...overrides,
  };
}

describe("getDefaultWeekday", () => {
  it("默认定位到服务端标记的今天", () => {
    expect(getDefaultWeekday(makeData())).toBe(4);
  });

  it("isToday 缺失时回退到匹配 today 日期", () => {
    const data = makeData({
      days: makeData().days.map((day) => ({ ...day, isToday: false })),
    });
    expect(getDefaultWeekday(data)).toBe(4);
  });

  it("无法匹配或数据为空时退回周一", () => {
    expect(getDefaultWeekday(null)).toBe(1);
    expect(
      getDefaultWeekday(makeData({ today: "2030-01-01", days: [] }))
    ).toBe(1);
  });
});

describe("filterScheduleItems", () => {
  const items = [
    makeItem({ animeId: 1, name: "站内未追", inSite: true, isFollowed: false }),
    makeItem({ animeId: 2, name: "站内已追", inSite: true, isFollowed: true }),
    makeItem({ animeId: null, bgmid: 3, name: "未收录", inSite: false }),
  ];

  it("默认保留全部条目", () => {
    expect(filterScheduleItems(items).map((item) => item.name)).toEqual([
      "站内未追",
      "站内已追",
      "未收录",
    ]);
  });

  it("showUnlisted=false 时隐藏站内未收录", () => {
    expect(
      filterScheduleItems(items, { showUnlisted: false }).map((item) => item.name)
    ).toEqual(["站内未追", "站内已追"]);
  });

  it("onlyFollowed=true 时只保留追番", () => {
    expect(
      filterScheduleItems(items, { onlyFollowed: true }).map((item) => item.name)
    ).toEqual(["站内已追"]);
  });

  it("两个筛选同时生效", () => {
    expect(
      filterScheduleItems(items, { showUnlisted: false, onlyFollowed: true }).map(
        (item) => item.name
      )
    ).toEqual(["站内已追"]);
  });
});

describe("sortScheduleItems", () => {
  it("按今日更新、站内、时刻、评分、名称排序且不修改原数组", () => {
    const items = [
      makeItem({ animeId: 1, name: "未知时间", airTime: null }),
      makeItem({ animeId: 2, name: "未收录早", inSite: false, airTime: "01:00" }),
      makeItem({ animeId: 3, name: "晚间低分", airTime: "21:00", ratingScore: 7 }),
      makeItem({ animeId: 4, name: "晚间高分", airTime: "21:00", ratingScore: 8.5 }),
      makeItem({ animeId: 5, name: "今日更新", airTime: "23:00", updatedToday: true }),
    ];
    const original = [...items];
    const sorted = sortScheduleItems(items);

    expect(sorted.map((item) => item.name)).toEqual([
      "今日更新",
      "晚间高分",
      "晚间低分",
      "未知时间",
      "未收录早",
    ]);
    expect(items).toEqual(original);
  });
});

describe("格式化与链接", () => {
  it("集数标签格式", () => {
    expect(formatEpisodeLabel("12")).toBe("第 12 话");
    expect(formatEpisodeLabel(" 3.5 ")).toBe("第 3.5 话");
    expect(formatEpisodeLabel("")).toBeNull();
    expect(formatEpisodeLabel("   ")).toBeNull();
    expect(formatEpisodeLabel(null)).toBeNull();
  });

  it("评分格式化", () => {
    expect(formatRating(7.5)).toBe("7.5");
    expect(formatRating(9)).toBe("9.0");
    expect(formatRating(0)).toBeNull();
    expect(formatRating(null)).toBeNull();
    expect(formatRating(Number.NaN)).toBeNull();
  });

  it("Bangumi 链接只接受正整数 bgmid", () => {
    expect(buildBangumiUrl(12345)).toBe("https://bgm.tv/subject/12345");
    expect(buildBangumiUrl(0)).toBeNull();
    expect(buildBangumiUrl(-1)).toBeNull();
    expect(buildBangumiUrl(1.2)).toBeNull();
    expect(buildBangumiUrl(null)).toBeNull();
  });

  it("日期标签格式化", () => {
    expect(formatDateLabel("2026-12-17")).toBe("12月17日");
    expect(formatDateLabel("2026-01-05")).toBe("1月5日");
    expect(formatDateLabel(null)).toBe("");
    expect(formatDateLabel("自定义")).toBe("自定义");
  });

  it("按星期查找日期块", () => {
    const data = makeData();
    expect(getDayByWeekday(data.days, 4)?.isToday).toBe(true);
    expect(getDayByWeekday(data.days, "unscheduled")).toBeNull();
    expect(weekdayLabel(1)).toBe("周一");
    expect(weekdayLabel(99)).toBe("");
  });
});
