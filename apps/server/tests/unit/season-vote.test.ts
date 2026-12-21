import { describe, it, expect } from "vitest";
import {
  buildSeasonVoteTitle,
  canExposeVoteCounts,
  compareVoteOptions,
  extractVoteTags,
  filterVoteOptions,
  formatVoteRemaining,
  getVoteEarlyPremiereRange,
  getVoteQuarterRange,
  isVoteOpen,
  normalizeSeasonMonth,
  pickBannerPosters,
  rankVoteOptions,
  resolveVotePhase,
  seasonNameOfMonth,
  shouldShowVoteOnHome,
  sortVoteOptions,
  toggleVoteSelection,
  VOTE_HOME_UPCOMING_WINDOW_DAYS,
  type VoteFilterableOption,
} from "@lavaanime/shared";
import {
  getBangumiSearchRawLength,
  getBangumiSearchTotal,
  parseBangumiSearchResults,
  parseBangumiSubjectForVote,
} from "../../services/v2/vote/bangumi.js";
import {
  isR18OrHentaiSubject,
  shouldAutoHideBangumiSubject,
} from "../../services/v2/vote/subject-filter.js";

const DAY = 24 * 60 * 60 * 1000;

function makeOption(
  overrides: Partial<VoteFilterableOption & { sortOrder: number; voteCount: number }> = {},
): VoteFilterableOption & { sortOrder: number; voteCount: number } {
  return {
    id: 1,
    bgmid: 1001,
    title: "星海旅人",
    originalTitle: "Star Voyager",
    airDate: "2027-01-10",
    voteCount: 0,
    sortOrder: 1,
    tags: ["科幻", "冒险"],
    ...overrides,
  };
}

describe("投票赛季与时间工具", () => {
  it("normalizeSeasonMonth 将月份归一到季度首月", () => {
    expect(normalizeSeasonMonth(1)).toBe(1);
    expect(normalizeSeasonMonth(3)).toBe(1);
    expect(normalizeSeasonMonth(4)).toBe(4);
    expect(normalizeSeasonMonth(6)).toBe(4);
    expect(normalizeSeasonMonth(7)).toBe(7);
    expect(normalizeSeasonMonth(9)).toBe(7);
    expect(normalizeSeasonMonth(10)).toBe(10);
    expect(normalizeSeasonMonth(12)).toBe(10);
    expect(normalizeSeasonMonth(Number.NaN)).toBe(1);
  });

  it("seasonNameOfMonth 与标题生成", () => {
    expect(seasonNameOfMonth(1)).toBe("冬季");
    expect(seasonNameOfMonth(5)).toBe("春季");
    expect(seasonNameOfMonth(8)).toBe("夏季");
    expect(seasonNameOfMonth(11)).toBe("秋季");
    expect(buildSeasonVoteTitle(2027, 1)).toBe("2027年1月冬季新番收录投票");
    expect(buildSeasonVoteTitle(2027, 10)).toBe("2027年10月秋季新番收录投票");
    expect(buildSeasonVoteTitle(2027, 12)).toBe("2027年10月秋季新番收录投票");
  });

  it("canExposeVoteCounts 仅在已截止或明确公开时返回 true", () => {
    expect(canExposeVoteCounts({ phase: "open", showLiveVotes: true })).toBe(true);
    expect(canExposeVoteCounts({ phase: "open", showLiveVotes: false })).toBe(false);
    expect(canExposeVoteCounts({ phase: "upcoming", showLiveVotes: false })).toBe(false);
    expect(canExposeVoteCounts({ phase: "closed", showLiveVotes: false })).toBe(true);
  });

  it("getVoteQuarterRange 计算跨年季度区间", () => {
    expect(getVoteQuarterRange(2027, 1)).toEqual({
      startDate: "2027-01-01",
      endDate: "2027-04-01",
    });
    expect(getVoteQuarterRange(2027, 4)).toEqual({
      startDate: "2027-04-01",
      endDate: "2027-07-01",
    });
    expect(getVoteQuarterRange(2027, 10)).toEqual({
      startDate: "2027-10-01",
      endDate: "2028-01-01",
    });
    expect(getVoteEarlyPremiereRange(2027, 1)).toEqual({
      startDate: "2026-12-18",
      endDate: "2027-01-01",
    });
    expect(getVoteEarlyPremiereRange(2027, 4)).toEqual({
      startDate: "2027-03-18",
      endDate: "2027-04-01",
    });
    expect(getVoteEarlyPremiereRange(2027, 10)).toEqual({
      startDate: "2027-09-17",
      endDate: "2027-10-01",
    });
    expect(getVoteEarlyPremiereRange(2028, 1)).toEqual({
      startDate: "2027-12-18",
      endDate: "2028-01-01",
    });
  });

  it("resolveVotePhase / isVoteOpen 处理各状态与时间边界", () => {
    const start = 1000;
    const end = 2000;
    expect(resolveVotePhase({ status: "draft", startTime: start, endTime: end }, 1500)).toBe(
      "upcoming",
    );
    expect(resolveVotePhase({ status: "closed", startTime: start, endTime: end }, 1500)).toBe(
      "closed",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 999)).toBe(
      "upcoming",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 1000)).toBe(
      "open",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 1999)).toBe(
      "open",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 2000)).toBe(
      "closed",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 2001)).toBe(
      "closed",
    );

    expect(isVoteOpen({ status: "open", startTime: start, endTime: end }, 1500)).toBe(true);
    expect(isVoteOpen({ status: "open", startTime: start, endTime: end }, 1000)).toBe(true);
    expect(isVoteOpen({ status: "open", startTime: start, endTime: end }, 2000)).toBe(false);
    expect(isVoteOpen({ status: "open", startTime: start, endTime: end }, 999)).toBe(false);
    expect(isVoteOpen({ status: "closed", startTime: start, endTime: end }, 1500)).toBe(false);
    expect(isVoteOpen({ status: "draft", startTime: start, endTime: end }, 1500)).toBe(false);
    expect(isVoteOpen({ status: "open", startTime: "bad", endTime: end }, 1500)).toBe(false);
  });

  it("formatVoteRemaining 按截止时间生成倒计时文案", () => {
    const now = 10 * DAY;
    expect(formatVoteRemaining("bad", now)).toBe("已截止");
    expect(formatVoteRemaining(now, now)).toBe("已截止");
    expect(formatVoteRemaining(now - 1, now)).toBe("已截止");
    expect(formatVoteRemaining(now + 30_000, now)).toBe("不足 1 分钟");
    expect(formatVoteRemaining(now + 60_000, now)).toBe("剩 1 分钟");
    expect(formatVoteRemaining(now + 61_000, now)).toBe("剩 2 分钟");
    expect(formatVoteRemaining(now + 60 * 60_000, now)).toBe("剩 1 小时");
    expect(formatVoteRemaining(now + 60 * 60_000 + 1, now)).toBe("剩 2 小时");
    expect(formatVoteRemaining(now + DAY, now)).toBe("剩 1 天");
    expect(formatVoteRemaining(now + 2 * DAY + 1, now)).toBe("剩 3 天");
  });

  it("shouldShowVoteOnHome 仅在开启且开放中或即将开始窗口内展示", () => {
    const now = 100 * DAY;
    expect(
      shouldShowVoteOnHome(
        { phase: "open", showOnHome: true, startTime: now - DAY },
        now,
      ),
    ).toBe(true);
    expect(
      shouldShowVoteOnHome(
        { phase: "open", showOnHome: false, startTime: now - DAY },
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowVoteOnHome(
        {
          phase: "upcoming",
          showOnHome: true,
          startTime: now + VOTE_HOME_UPCOMING_WINDOW_DAYS * DAY,
        },
        now,
      ),
    ).toBe(true);
    expect(
      shouldShowVoteOnHome(
        {
          phase: "upcoming",
          showOnHome: true,
          startTime: now + VOTE_HOME_UPCOMING_WINDOW_DAYS * DAY + 1,
        },
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowVoteOnHome(
        { phase: "upcoming", showOnHome: true, startTime: now - 1 },
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowVoteOnHome(
        { phase: "closed", showOnHome: true, startTime: now - DAY },
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowVoteOnHome(
        { phase: "upcoming", showOnHome: true, startTime: "invalid" },
        now,
      ),
    ).toBe(false);
  });
});

describe("候选排序、筛选与选择限制", () => {
  const options = [
    makeOption({
      id: 3,
      bgmid: 3003,
      title: "异世界食堂",
      originalTitle: "Isekai Diner",
      airDate: "2027-01-05",
      voteCount: 2,
      sortOrder: 3,
      tags: ["美食", "奇幻"],
    }),
    makeOption({
      id: 1,
      bgmid: 1001,
      title: "星海旅人",
      originalTitle: "Star Voyager",
      airDate: "2027-01-10",
      voteCount: 5,
      sortOrder: 1,
      tags: ["科幻", "冒险"],
    }),
    makeOption({
      id: 2,
      bgmid: 2002,
      title: "街头乐队",
      originalTitle: null,
      airDate: null,
      voteCount: 5,
      sortOrder: 2,
      tags: ["音乐", "科幻"],
    }),
    makeOption({
      id: 4,
      bgmid: 4004,
      title: "平行校园",
      originalTitle: "Parallel School",
      airDate: "2027-01-10",
      voteCount: 1,
      sortOrder: 0,
      tags: [],
    }),
  ];

  it("默认按开播日期升序，同日按票数降序", () => {
    const sorted = sortVoteOptions(options, "airDate");
    expect(sorted.map((item) => item.id)).toEqual([3, 1, 4, 2]);
  });

  it("票数模式按票数降序，同票按开播日期升序", () => {
    const sorted = sortVoteOptions(options, "votes");
    expect(sorted.map((item) => item.id)).toEqual([1, 2, 3, 4]);
    expect(rankVoteOptions(options).map((item) => item.id)).toEqual([1, 2, 3, 4]);
  });

  it("完全同日期同票数时按 sortOrder 与 id 稳定排序", () => {
    const a = makeOption({ id: 9, airDate: "2027-01-01", voteCount: 3, sortOrder: 2 });
    const b = makeOption({ id: 8, airDate: "2027-01-01", voteCount: 3, sortOrder: 1 });
    const c = makeOption({ id: 7, airDate: "2027-01-01", voteCount: 3, sortOrder: 1 });
    expect(compareVoteOptions(a, b, "votes")).toBeGreaterThan(0);
    expect(sortVoteOptions([a, b, c], "votes").map((item) => item.id)).toEqual([7, 8, 9]);
  });

  it("关键词可匹配中文标题、原名、bgmid 与标签", () => {
    expect(filterVoteOptions(options, { query: "星海" }).map((o) => o.id)).toEqual([1]);
    expect(filterVoteOptions(options, { query: "STAR" }).map((o) => o.id)).toEqual([1]);
    expect(filterVoteOptions(options, { query: "2002" }).map((o) => o.id)).toEqual([2]);
    expect(filterVoteOptions(options, { query: "科幻" }).map((o) => o.id)).toEqual([1, 2]);
    expect(filterVoteOptions(options, { query: "不存在" })).toEqual([]);
  });

  it("标签与仅看已选可叠加筛选", () => {
    expect(filterVoteOptions(options, { tag: "科幻" }).map((o) => o.id)).toEqual([1, 2]);
    expect(
      filterVoteOptions(options, { tag: "科幻", onlySelected: true, selectedIds: [2, 3] }).map(
        (o) => o.id,
      ),
    ).toEqual([2]);
    expect(
      filterVoteOptions(options, { onlySelected: true, selectedIds: [4, 1] }).map((o) => o.id),
    ).toEqual([1, 4]);
  });

  it("toggleVoteSelection 处理添加、去重、取消与上限", () => {
    const initial: number[] = [];
    const first = toggleVoteSelection(initial, 1, 2);
    expect(first).toEqual({ ids: [1], added: true, removed: false, limitReached: false });
    const second = toggleVoteSelection(first.ids, 2, 2);
    expect(second.ids).toEqual([1, 2]);
    const blocked = toggleVoteSelection(second.ids, 3, 2);
    expect(blocked).toEqual({
      ids: [1, 2],
      added: false,
      removed: false,
      limitReached: true,
    });
    const removed = toggleVoteSelection(blocked.ids, 1, 2);
    expect(removed).toEqual({ ids: [2], added: false, removed: true, limitReached: false });
    const deduped = toggleVoteSelection([1, 1, 2], 3, 3);
    expect(deduped.ids).toEqual([1, 2, 3]);
  });

  it("extractVoteTags 按出现次数与名称排序并限制数量", () => {
    const tags = extractVoteTags(
      [
        { tags: ["科幻", "冒险", "  "] },
        { tags: ["科幻", "奇幻"] },
        { tags: ["冒险", "科幻"] },
        { tags: ["音乐"] },
      ],
      3,
    );
    expect(tags).toEqual(["科幻", "冒险", "奇幻"]);
    expect(extractVoteTags([], 5)).toEqual([]);
    expect(extractVoteTags([{ tags: ["A"] }], 0)).toEqual([]);
  });

  it("pickBannerPosters 去重、过滤空值并按上限采样", () => {
    expect(pickBannerPosters([null, "", "  ", "a", "a", " b "], 12)).toEqual(["a", "b"]);
    expect(pickBannerPosters(["1", "2", "3"], 0)).toEqual([]);
    expect(pickBannerPosters(["1", "2", "3"], 1)).toEqual(["1"]);
    const many = Array.from({ length: 20 }, (_, index) => `p${index + 1}`);
    const picked = pickBannerPosters(many, 12);
    expect(picked).toHaveLength(12);
    expect(picked[0]).toBe("p1");
    expect(picked[11]).toBe("p20");
    expect(new Set(picked).size).toBe(12);
  });
});

describe("Bangumi 导入过滤与预隐藏", () => {
  it("699329 的 nsfw 为 false 但里番标签占比高，必须直接过滤", () => {
    const subject = {
      id: 699329,
      name: "カラダにイイ男",
      platform: "TV",
      nsfw: false,
      tags: [
        { name: "里番", count: 4 },
        { name: "漫画改", count: 2 },
        { name: "泡面番", count: 1 },
        { name: "2027", count: 1 },
        { name: "日本动画", count: 1 },
        { name: "TV", count: 1 },
        { name: "僧侣", count: 1 },
        { name: "2027年1月", count: 1 },
        { name: "日本", count: 1 },
      ],
      meta_tags: ["TV", "日本", "漫画改"],
    };
    expect(isR18OrHentaiSubject(subject)).toBe(true);
  });

  it("正常番剧的玩梗「里番」标签与擦边 TV 不会被误杀", () => {
    const mygo = {
      id: 548133,
      name: "BanG Dream! MyGO!!!!! // Ave Mujica",
      nsfw: false,
      tags: [
        { name: "原创", count: 225 },
        { name: "TV", count: 156 },
        { name: "音乐", count: 134 },
        { name: "BandDream", count: 132 },
        { name: "2027年1月", count: 115 },
        { name: "无法预测的命运之舞台", count: 110 },
        { name: "乐队", count: 95 },
        { name: "百合", count: 92 },
        { name: "日本", count: 70 },
        { name: "里番", count: 27 },
        { name: "大粪", count: 20 },
        { name: "答辩", count: 4 },
      ],
      meta_tags: ["TV", "日本", "原创", "音乐"],
    };
    const ecchiTv = {
      id: 478555,
      name: "在遍地都是丧尸的世界里唯独我不被袭击",
      nsfw: false,
      tags: [
        { name: "TV", count: 28 },
        { name: "小说改", count: 27 },
        { name: "2027年1月", count: 24 },
        { name: "日本", count: 14 },
        { name: "里番", count: 13 },
        { name: "肉番", count: 3 },
        { name: "巨乳", count: 1 },
      ],
      meta_tags: ["TV", "日本", "小说改"],
    };
    expect(isR18OrHentaiSubject(mygo)).toBe(false);
    expect(isR18OrHentaiSubject(ecchiTv)).toBe(false);
  });

  it("nsfw 与明确成人标签优先拦截，异常输入安全返回 false", () => {
    expect(isR18OrHentaiSubject({ nsfw: true })).toBe(true);
    expect(
      isR18OrHentaiSubject({ tags: [{ name: "R-18", count: 1 }] })
    ).toBe(true);
    expect(
      isR18OrHentaiSubject({ meta_tags: ["18禁"] })
    ).toBe(true);
    expect(isR18OrHentaiSubject({ tags: [{ name: "里番", count: 1 }] })).toBe(
      false
    );
    expect(isR18OrHentaiSubject(null)).toBe(false);
    expect(isR18OrHentaiSubject({ tags: "bad" })).toBe(false);
  });

  it("自动预隐藏：只保留有日本信号的 TV/WEB，不误杀网飞日本 WEB", () => {
    expect(
      shouldAutoHideBangumiSubject(
        { name: "日本 TV", meta_tags: ["TV", "日本"] },
        "TV"
      )
    ).toBe(false);
    expect(
      shouldAutoHideBangumiSubject(
        { name: "日本剧场版", meta_tags: ["剧场版", "日本"] },
        "剧场版"
      )
    ).toBe(true);
    expect(
      shouldAutoHideBangumiSubject(
        { name: "American Show", meta_tags: ["TV", "美国"] },
        "TV"
      )
    ).toBe(true);
    expect(
      shouldAutoHideBangumiSubject(
        {
          name: "ディズニー ツイステッドワンダーランド",
          meta_tags: ["游戏改", "WEB"],
          tags: [{ name: "日本动画", count: 1 }],
        },
        "WEB"
      )
    ).toBe(false);
    expect(
      shouldAutoHideBangumiSubject(
        {
          name: "Invincible Season 5",
          meta_tags: ["WEB"],
          tags: [{ name: "WEB", count: 2 }],
        },
        "WEB"
      )
    ).toBe(true);
    expect(
      shouldAutoHideBangumiSubject(
        { name: "SEKIRO: NO DEFEAT", meta_tags: ["TV", "游戏改"], tags: [{ name: "日本", count: 2 }] },
        "TV"
      )
    ).toBe(false);
    expect(
      shouldAutoHideBangumiSubject(
        { name: "国产动画", meta_tags: ["WEB", "中国"] },
        "WEB"
      )
    ).toBe(true);
    expect(
      shouldAutoHideBangumiSubject(
        { name: "日韩合拍", meta_tags: ["TV", "日本", "韩国"] },
        "TV"
      )
    ).toBe(false);
    expect(
      shouldAutoHideBangumiSubject({ name: "无名条目" }, null)
    ).toBe(true);
  });
});

describe("Bangumi 候选项解析", () => {
  it("优先使用中文名，缺失时回退原名并保留原名", () => {
    const parsed = parseBangumiSubjectForVote({
      id: 100,
      name: "Original Title",
      name_cn: "中文标题",
      air_date: "2027-01-12",
      images: {
        large: "https://lain.bgm.tv/pic/cover/l/a.jpg",
        common: "https://lain.bgm.tv/pic/cover/c/a.jpg",
      },
      summary: "  简介内容  ",
      platform: "TV",
      tags: [
        { name: "科幻", count: 10 },
        { name: "日本", count: 99 },
        { name: "动画", count: 88 },
        { name: "12345", count: 50 },
        { name: "超".repeat(25), count: 30 },
        { name: "冒险", count: 20 },
        { name: "科幻", count: 5 },
        { name: "恋爱", count: 15 },
        { name: "日常", count: 12 },
        { name: "校园", count: 14 },
        { name: "音乐", count: 1 },
      ],
    });
    expect(parsed).toEqual({
      bgmid: 100,
      title: "中文标题",
      originalTitle: "Original Title",
      poster: "https://lain.bgm.tv/pic/cover/l/a.jpg",
      airDate: "2027-01-12",
      tags: ["冒险", "恋爱", "校园", "日常", "科幻"],
      summary: "简介内容",
      platform: "TV",
    });

    const fallback = parseBangumiSubjectForVote({
      id: "101",
      name: "Name Only",
      name_cn: "   ",
    });
    expect(fallback?.title).toBe("Name Only");
    expect(fallback?.originalTitle).toBe("Name Only");
    expect(fallback?.poster).toBeNull();
    expect(fallback?.airDate).toBeNull();
    expect(fallback?.tags).toEqual([]);
  });

  it("封面按 large/common/medium/small/grid 回退，日期支持年月", () => {
    const raw = parseBangumiSubjectForVote({
      id: 102,
      name_cn: "封面回退",
      date: "2027-04",
      images: {
        common: "https://lain.bgm.tv/pic/cover/c/x.jpg",
        grid: "https://lain.bgm.tv/pic/cover/g/x.jpg",
      },
    });
    expect(raw?.poster).toBe("https://lain.bgm.tv/pic/cover/c/x.jpg");
    expect(raw?.airDate).toBe("2027-04-01");

    const noPoster = parseBangumiSubjectForVote({
      id: 103,
      name_cn: "无封面",
      air_date: "未知日期",
      images: { large: "  " },
    });
    expect(noPoster?.poster).toBeNull();
    expect(noPoster?.airDate).toBeNull();
  });

  it("platform 缺失时从 meta_tags / tags 补全并归一化常见别名", () => {
    const fromMeta = parseBangumiSubjectForVote({
      id: 104,
      name: "Meta Platform",
      meta_tags: ["日本", "WEB"],
    });
    expect(fromMeta?.platform).toBe("WEB");

    const fromTags = parseBangumiSubjectForVote({
      id: 105,
      name: "Tag Platform",
      tags: [{ name: "剧场版", count: 10 }],
    });
    expect(fromTags?.platform).toBe("剧场版");

    const alias = parseBangumiSubjectForVote({
      id: 106,
      name: "Alias Platform",
      platform: " TVA ",
    });
    expect(alias?.platform).toBe("TV");

    const unknown = parseBangumiSubjectForVote({
      id: 107,
      name: "Unknown Platform",
      platform: "短片",
    });
    expect(unknown?.platform).toBe("短片");

    const none = parseBangumiSubjectForVote({
      id: 108,
      name: "No Platform",
      platform: "  ",
      meta_tags: ["日本"],
      tags: [{ name: "日本", count: 1 }],
    });
    expect(none?.platform).toBeNull();
  });

  it("空标题或异常 ID 返回 null", () => {
    expect(parseBangumiSubjectForVote(null)).toBeNull();
    expect(parseBangumiSubjectForVote([])).toBeNull();
    expect(parseBangumiSubjectForVote({ id: 0, name: "A" })).toBeNull();
    expect(parseBangumiSubjectForVote({ id: "abc", name: "A" })).toBeNull();
    expect(parseBangumiSubjectForVote({ id: 1, name: " ", name_cn: "" })).toBeNull();
    expect(parseBangumiSubjectForVote({ id: 1 })).toBeNull();
  });

  it("parseBangumiSearchResults 去重、过滤并按开播日期升序", () => {
    const payload = {
      total: 99,
      data: [
        {
          id: 3,
          name: "无日期",
        },
        {
          id: 2,
          name: "二月",
          name_cn: "二月番",
          air_date: "2027-02-01",
        },
        {
          id: 1,
          name: "一月",
          name_cn: "一月番",
          air_date: "2027-01-05",
        },
        {
          id: 1,
          name: "重复条目",
          name_cn: "重复番",
          air_date: "2027-01-01",
        },
        {
          id: 0,
          name_cn: "非法条目",
        },
      ],
    };
    const parsed = parseBangumiSearchResults(payload);
    expect(parsed.map((item) => item.bgmid)).toEqual([1, 2, 3]);
    expect(parsed[0].title).toBe("一月番");
    expect(getBangumiSearchRawLength(payload)).toBe(5);
    expect(getBangumiSearchTotal(payload)).toBe(99);
  });

  it("兼容纯数组搜索响应并计算默认总数", () => {
    const arrayPayload = [
      { id: 5, name_cn: "数组番", air_date: "2027-03-01" },
      { id: 4, name_cn: "数组番二", air_date: "2027-01-01" },
    ];
    expect(getBangumiSearchRawLength(arrayPayload)).toBe(2);
    expect(getBangumiSearchTotal(arrayPayload)).toBe(2);
    expect(parseBangumiSearchResults(arrayPayload).map((item) => item.bgmid)).toEqual([4, 5]);
    expect(getBangumiSearchRawLength(null)).toBe(0);
    expect(getBangumiSearchTotal({ total: "bad" })).toBe(0);
    expect(getBangumiSearchTotal({ data: [{ id: 1, name: "A" }] })).toBe(0);
    expect(parseBangumiSearchResults({ data: "bad" })).toEqual([]);
  });
});
