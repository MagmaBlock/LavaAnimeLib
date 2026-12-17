import { describe, expect, it } from "vitest";
import type { AiringScheduleItem } from "@lavaanime/shared";
import {
  beijingDateString,
  beijingDayRangeMs,
  convertJstSlot,
  currentBeijingSeason,
  getWeekDates,
  isoWeekdayOfDateString,
  parseAirTime,
  parseFlexibleDateString,
  seasonMonthOfType,
  seasonTypeForMonth,
  toBeijingDateParts,
} from "../../common/tools/beijing-time.js";
import {
  buildBangumiUrl,
  buildScheduleDays,
  cleanAnimeTitle,
  computeSiteEpisodeStats,
  deriveMetadataSlot,
  hasUpdateInRange,
  parseChineseWeekday,
  parseSiteBgmid,
  parseSiteEpisodeFile,
  sortUnscheduledItems,
} from "../../services/v2/anime/airing-schedule-core.js";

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

describe("北京时间与星期换算", () => {
  it("按 UTC+8 计算北京日期与 ISO 星期", () => {
    expect(beijingDateString(new Date("2026-12-17T15:59:59.000Z"))).toBe("2026-12-17");
    expect(beijingDateString(new Date("2026-12-17T16:00:00.000Z"))).toBe("2026-12-18");

    const parts = toBeijingDateParts(new Date("2026-12-17T16:30:00.000Z"));
    expect(parts).toMatchObject({ year: 2026, month: 12, day: 18, weekday: 5 });
    expect(isoWeekdayOfDateString("2026-12-17")).toBe(4);
    expect(isoWeekdayOfDateString("2026-12-20")).toBe(7);
  });

  it("北京自然日区间为当日 00:00 至次日 00:00", () => {
    const range = beijingDayRangeMs(new Date("2026-12-17T16:30:00.000Z"));
    expect(new Date(range.start).toISOString()).toBe("2026-12-17T16:00:00.000Z");
    expect(new Date(range.end).toISOString()).toBe("2026-12-18T16:00:00.000Z");

    expect(hasUpdateInRange([range.start], range.start, range.end)).toBe(true);
    expect(hasUpdateInRange([range.end], range.start, range.end)).toBe(false);
    expect(hasUpdateInRange([range.start - 1], range.start, range.end)).toBe(false);
  });

  it("生成周一至周日的日期列表", () => {
    expect(getWeekDates("2026-12-17")).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(getWeekDates("2026-12-14")[0]).toBe("2026-12-14");
    expect(getWeekDates("2026-12-20")[6]).toBe("2026-12-20");
    expect(getWeekDates("bad")).toEqual([]);
  });

  it("按北京日期推导季度", () => {
    expect(currentBeijingSeason(new Date("2026-12-17T16:30:00.000Z"))).toEqual({
      year: "2026年",
      type: "10月秋",
    });
    expect(currentBeijingSeason(new Date("2026-03-31T16:30:00.000Z"))).toEqual({
      year: "2026年",
      type: "4月春",
    });
    expect(seasonTypeForMonth(1)).toBe("1月冬");
    expect(seasonTypeForMonth(3)).toBe("1月冬");
    expect(seasonTypeForMonth(4)).toBe("4月春");
    expect(seasonTypeForMonth(7)).toBe("7月夏");
    expect(seasonTypeForMonth(12)).toBe("10月秋");
    expect(seasonMonthOfType("10月秋")).toBe(10);
    expect(seasonMonthOfType("春")).toBeNull();
  });

  it("解析放送时刻并支持 24:00-29:59 深夜表记", () => {
    expect(parseAirTime("22:30")).toEqual({ hour: 22, minute: 30 });
    expect(parseAirTime("24:00")).toEqual({ hour: 24, minute: 0 });
    expect(parseAirTime("25:30")).toEqual({ hour: 25, minute: 30 });
    expect(parseAirTime("29:59")).toEqual({ hour: 29, minute: 59 });
    expect(parseAirTime("30:00")).toBeNull();
    expect(parseAirTime("23:60")).toBeNull();
    expect(parseAirTime("abc")).toBeNull();
  });

  it("解析 YYYY-MM-DD 与中文灵活日期", () => {
    expect(parseFlexibleDateString("2026年10月5日")).toMatchObject({
      date: "2026-10-05",
      weekday: 1,
    });
    expect(parseFlexibleDateString("2026/1/5")).toMatchObject({ date: "2026-01-05" });
    expect(parseFlexibleDateString("2026-02-30")).toBeNull();
    expect(parseFlexibleDateString("2026-10")).toBeNull();
  });

  it("JST 深夜 25:00 跨日换算为北京时间", () => {
    const slot = convertJstSlot({ date: "2026-12-19", time: "25:00" });
    expect(slot).toEqual({
      airDate: "2026-12-20",
      airTime: "00:00",
      weekday: 7,
    });
  });

  it("JST 24:30 换算为前一天 23:30", () => {
    const slot = convertJstSlot({ date: "2026-12-19", time: "24:30" });
    expect(slot).toEqual({
      airDate: "2026-12-19",
      airTime: "23:30",
      weekday: 6,
    });
  });

  it("JST 普通时刻提前 1 小时", () => {
    const slot = convertJstSlot({ date: "2026-12-19", time: "22:00" });
    expect(slot).toEqual({
      airDate: "2026-12-19",
      airTime: "21:00",
      weekday: 6,
    });
  });

  it("只有星期没有具体日期时仍能换算星期与时刻", () => {
    const slot = convertJstSlot({ weekday: 1, time: "25:30" });
    expect(slot).toEqual({
      airDate: null,
      airTime: "00:30",
      weekday: 2,
    });

    const noTime = convertJstSlot({ weekday: 5, time: null });
    expect(noTime).toEqual({ airDate: null, airTime: null, weekday: 5 });
  });

  it("缺少日期和星期时返回 null", () => {
    expect(convertJstSlot({ time: "22:00" })).toBeNull();
    expect(convertJstSlot({})).toBeNull();
  });
});

describe("本地元数据推导放送时段", () => {
  it("episode 首集 airdate 优先于 subject.date", () => {
    const slot = deriveMetadataSlot({
      subjectDate: "2026-01-01",
      episodeAirdate: "2026-12-18",
      infobox: { 放送时间: "22:00" },
    });
    expect(slot).toEqual({
      airDate: "2026-12-18",
      airTime: "21:00",
      weekday: 5,
    });
  });

  it("subject.date 完整日期可推导，JST 深夜跨日", () => {
    const slot = deriveMetadataSlot({
      subjectDate: "2026-12-19",
      infobox: { 放送时间: "25:00" },
    });
    expect(slot).toEqual({
      airDate: "2026-12-20",
      airTime: "00:00",
      weekday: 7,
    });
  });

  it("infobox 放送开始支持中文日期格式", () => {
    const slot = deriveMetadataSlot({
      infobox: { 放送开始: "2026年12月19日", 放送时刻: "24:30" },
    });
    expect(slot).toEqual({
      airDate: "2026-12-19",
      airTime: "23:30",
      weekday: 6,
    });
  });

  it("YYYY-MM 不猜测星期，回退到放送星期", () => {
    const slot = deriveMetadataSlot({
      subjectDate: "2026-10",
      infobox: { 放送星期: "星期五", 放送时间: "22:00" },
    });
    expect(slot).toEqual({
      airDate: null,
      airTime: "21:00",
      weekday: 5,
    });
  });

  it("无可用信息时返回 null", () => {
    expect(deriveMetadataSlot({ subjectDate: "2026-10", infobox: {} })).toBeNull();
    expect(deriveMetadataSlot({})).toBeNull();
  });

  it("解析中文星期与清洗标题", () => {
    expect(parseChineseWeekday("星期五")).toBe(5);
    expect(parseChineseWeekday("每周天")).toBe(7);
    expect(parseChineseWeekday("周一")).toBe(1);
    expect(parseChineseWeekday("不知道")).toBeNull();
    expect(cleanAnimeTitle("[BDRip] 测试  番剧 [NSFW]")).toBe("测试 番剧");
  });
});

describe("站内 bgmid 与 Bangumi 链接", () => {
  it("只接受合法纯数字 bgmid 并排除哨兵", () => {
    expect(parseSiteBgmid("12345")).toBe(12345);
    expect(parseSiteBgmid(" 42 ")).toBe(42);
    expect(parseSiteBgmid("000000")).toBeNull();
    expect(parseSiteBgmid("0")).toBeNull();
    expect(parseSiteBgmid("abc")).toBeNull();
    expect(parseSiteBgmid("-5")).toBeNull();
    expect(parseSiteBgmid(null)).toBeNull();
  });

  it("构造安全的 Bangumi 条目链接", () => {
    expect(buildBangumiUrl(12345)).toBe("https://bgm.tv/subject/12345");
    expect(buildBangumiUrl(0)).toBeNull();
    expect(buildBangumiUrl(1.5)).toBeNull();
    expect(buildBangumiUrl(null)).toBeNull();
  });
});

describe("站内最新集数与更新判定", () => {
  const FILE_171 =
    "[ANi] 黑色五葉草 Season 2 - 171 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4";
  const FILE_180 =
    "[ANi] 黑色五葉草 Season 2 - 180 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4";
  const FILE_03 =
    "[Studio GreenTea] Ao no Hako S2 [03][WebRip][HEVC-10bit 1080p AAC][JPSC].mkv";

  it("解析文件名集数并忽略特典与字幕文件", () => {
    const parsed = parseSiteEpisodeFile(FILE_180, "E180.mp4", {
      episodeStart: null,
      eps: 24,
    });
    expect(parsed).toEqual({ episode: "180", numeric: 180 });

    expect(
      parseSiteEpisodeFile(FILE_180, "E180.mp4", { episodeStart: null, eps: 24 })
    ).not.toBeNull();
    expect(
      parseSiteEpisodeFile(
        "[ANi] 黑色五葉草 Season 2 SP01 [1080P].mp4",
        "SP01.mp4",
        { episodeStart: null, eps: 24 }
      )
    ).toBeNull();
    expect(
      parseSiteEpisodeFile(FILE_180, "E180.mp4", { episodeStart: null, eps: 24 })
    ).not.toBeNull();
    expect(
      parseSiteEpisodeFile(
        "[ANi] 黑色五葉草 Season 2 - 180 [1080P].ass",
        "sub.ass",
        { episodeStart: null, eps: 24 }
      )
    ).toBeNull();
  });

  it("遵循 episode_start 偏移", () => {
    const parsed = parseSiteEpisodeFile(FILE_03, "E03.mkv", {
      episodeStart: 12,
      eps: 12,
    });
    expect(parsed).toEqual({ episode: "14", numeric: 14 });
  });

  it("统计最新集数、更新时间、跨节点去重与忽略特殊文件", () => {
    const stats = computeSiteEpisodeStats(
      [
        { relativePath: "E171.mp4", name: FILE_171, firstSeenAt: 2000 },
        { relativePath: "E171.mp4", name: FILE_171, firstSeenAt: 1000 },
        { relativePath: "E180.mp4", name: FILE_180, firstSeenAt: 3000 },
        {
          relativePath: "SP01.mp4",
          name: "[ANi] 黑色五葉草 Season 2 SP01 [1080P].mp4",
          firstSeenAt: 4000,
        },
        {
          relativePath: "sub.ass",
          name: "[ANi] 黑色五葉草 Season 2 - 180 [1080P].ass",
          firstSeenAt: 5000,
        },
      ],
      { episodeStart: null, eps: 24 }
    );

    expect(stats.latestEpisode).toBe("180");
    expect(stats.latestUpdatedAt).toBe(3000);
    expect(stats.fileTimes).toEqual([1000, 3000]);
  });

  it("没有有效文件时返回空统计", () => {
    const stats = computeSiteEpisodeStats([], { episodeStart: null, eps: 12 });
    expect(stats).toEqual({ latestEpisode: null, latestUpdatedAt: null, fileTimes: [] });
  });

  it("合集子目录内 12 集正片可正确推导 latestEpisode = 12，特典目录被忽略", () => {
    const folder =
      "[亿次研同好会&三明治摆烂组] 日本三国 [01-12 修正合集][简日内嵌][WebRip H264 8bit 1080P AAC]";
    const files = Array.from({ length: 12 }, (_, index) => {
      const episode = index + 1;
      const name = `[Billion Meta Lab&smzase] Nippon Sangoku - S01E${String(episode).padStart(2, "0")} - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4`;
      return {
        relativePath: `${folder}/${name}`,
        name,
        firstSeenAt: 1000 + episode,
      };
    });
    files.push(
      {
        relativePath: "SP/01.mp4",
        name: "01.mp4",
        firstSeenAt: 9999,
      },
      {
        relativePath: "OVA/01.mp4",
        name: "01.mp4",
        firstSeenAt: 9999,
      },
      {
        relativePath: "特典/01.mp4",
        name: "01.mp4",
        firstSeenAt: 9999,
      },
    );

    const sample = parseSiteEpisodeFile(files[11].name, files[11].relativePath, {
      episodeStart: 1,
      eps: 12,
    });
    expect(sample).toEqual({ episode: "12", numeric: 12 });

    const stats = computeSiteEpisodeStats(files, { episodeStart: 1, eps: 12 });
    expect(stats.latestEpisode).toBe("12");
    expect(stats.latestUpdatedAt).toBe(1012);
    expect(stats.fileTimes).toHaveLength(12);
  });

  it("特典目录与单文件合集不参与站内集数统计", () => {
    for (const [relativePath, name] of [
      ["SP/01.mp4", "01.mp4"],
      ["OVA/01.mp4", "01.mp4"],
      ["Specials/E01.mp4", "E01.mp4"],
      ["特典/01.mp4", "01.mp4"],
      ["NCOP/01.mp4", "01.mp4"],
      ["PV/01.mp4", "01.mp4"],
      ["日本三国 [01-12 修正合集].mp4", "日本三国 [01-12 修正合集].mp4"],
    ] as const) {
      expect(
        parseSiteEpisodeFile(name, relativePath, { episodeStart: null, eps: 12 }),
      ).toBeNull();
    }
  });
});

describe("时间表排序与分桶", () => {
  it("同日排序：今日更新 > 站内 > 时刻 > 评分 > 名称", () => {
    const todayUpdated = makeItem({
      animeId: 1,
      name: "今日更新",
      updatedToday: true,
      airTime: "23:00",
    });
    const early = makeItem({
      animeId: 2,
      name: "早间",
      airTime: "09:00",
      ratingScore: 6,
    });
    const highRating = makeItem({
      animeId: 3,
      name: "晚间高分",
      airTime: "21:00",
      ratingScore: 8.5,
    });
    const unlisted = makeItem({
      animeId: null,
      bgmid: 4,
      inSite: false,
      name: "未收录",
      airTime: "01:00",
    });
    const noTime = makeItem({
      animeId: 5,
      name: "未知时间",
      airTime: null,
    });

    const { days, unscheduled } = buildScheduleDays(
      [noTime, unlisted, early, highRating, todayUpdated],
      "2026-12-17"
    );

    expect(unscheduled).toEqual([]);
    expect(days).toHaveLength(7);
    expect(days.map((day) => day.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    const thursday = days[3];
    expect(thursday).toMatchObject({ weekday: 4, label: "周四", isToday: true });
    expect(thursday.items.map((item) => item.name)).toEqual([
      "今日更新",
      "早间",
      "晚间高分",
      "未知时间",
      "未收录",
    ]);
  });

  it("weekday 为空时落入待定并按更新时间/评分排序", () => {
    const items = [
      makeItem({ weekday: null, name: "低分", ratingScore: 6 }),
      makeItem({ weekday: null, name: "高分", ratingScore: 9 }),
      makeItem({ weekday: null, name: "今日更新", ratingScore: 1, updatedToday: true }),
      makeItem({ weekday: 2, name: "周二" }),
    ];
    const { days, unscheduled } = buildScheduleDays(items, "2026-12-17");
    expect(days[1].items.map((item) => item.name)).toEqual(["周二"]);
    expect(unscheduled.map((item) => item.name)).toEqual(["今日更新", "高分", "低分"]);

    expect(
      sortUnscheduledItems([
        makeItem({ weekday: null, name: "B", ratingScore: 8 }),
        makeItem({ weekday: null, name: "A", ratingScore: 8 }),
      ]).map((item) => item.name)
    ).toEqual(["A", "B"]);
  });
});
