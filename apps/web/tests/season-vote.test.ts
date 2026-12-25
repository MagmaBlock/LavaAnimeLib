import { describe, expect, it } from "vitest";
import type { AdminVoteOption } from "@lavaanime/shared";
import {
  buildSeasonVoteTitle,
  extractVoteTags,
  filterVoteOptions,
  formatVoteRemaining,
  isVoteOpen,
  normalizeSeasonMonth,
  pickBannerPosters,
  resolveDefaultVoteSortMode,
  resolveVotePhase,
  shouldShowVoteOnHome,
  sortVoteOptions,
  toggleVoteSelection,
} from "@lavaanime/shared";
import {
  buildAdminVoteFrontPath,
  buildDefaultVoteTitle,
  buildDefaultVoteTimes,
  buildTopNVoteList,
  formatVoteDateTime,
  fromDateTimeLocalValue,
  nextSeasonAfter,
  parseVoteTagInput,
  seasonMonthLabel,
  suggestNextSeasonVote,
  toDateTimeLocalValue,
} from "../utils/vote-admin";
import {
  dismissHomeVote,
  homeVoteDismissKey,
  isHomeVoteDismissed,
} from "../utils/vote-home";

function makeAdminOption(overrides: Partial<AdminVoteOption> = {}): AdminVoteOption {
  return {
    id: 1,
    bgmid: 1001,
    title: "候选番剧",
    originalTitle: null,
    poster: null,
    airDate: "2027-01-10",
    tags: ["科幻"],
    summary: "",
    platform: "TV",
    adminNote: "",
    sortOrder: 1,
    voteCount: 0,
    hidden: false,
    ...overrides,
  };
}

describe("前端投票纯逻辑", () => {
  it("阶段、开放判断与倒计时", () => {
    const start = 1_000;
    const end = 2_000;
    expect(normalizeSeasonMonth(11)).toBe(10);
    expect(buildSeasonVoteTitle(2027, 1)).toBe("2027年1月冬季新番收录投票");
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 999)).toBe(
      "upcoming",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 1500)).toBe(
      "open",
    );
    expect(resolveVotePhase({ status: "open", startTime: start, endTime: end }, 2000)).toBe(
      "closed",
    );
    expect(isVoteOpen({ status: "open", startTime: start, endTime: end }, 1500)).toBe(true);
    expect(isVoteOpen({ status: "open", startTime: start, endTime: end }, 2000)).toBe(false);
    expect(formatVoteRemaining(1500, 1000)).toBe("不足 1 分钟");
    expect(formatVoteRemaining(1000 + 3 * 3600_000, 1000)).toBe("剩 3 小时");
    expect(formatVoteRemaining(1000, 1000)).toBe("已截止");
  });

  it("首页入口展示窗口与海报墙采样", () => {
    const now = 1_000_000;
    const day = 24 * 3600_000;
    expect(
      shouldShowVoteOnHome(
        { phase: "upcoming", showOnHome: true, startTime: now + 14 * day },
        now,
      ),
    ).toBe(true);
    expect(
      shouldShowVoteOnHome(
        { phase: "upcoming", showOnHome: true, startTime: now + 14 * day + 1 },
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowVoteOnHome({ phase: "closed", showOnHome: true, startTime: now - day }, now),
    ).toBe(false);
    expect(pickBannerPosters(["a", "a", "", "b", "c"], 2)).toEqual(["a", "c"]);
  });

  it("前台默认排序：开放 / 预览公开票数时按票数，隐藏票数或未开始时按开播日期", () => {
    // 开放态 + 公开实时票数 → 默认按票数从高到低
    expect(
      resolveDefaultVoteSortMode({ phase: "open", showLiveVotes: true })
    ).toBe("votes");
    // 开放态 + 隐藏实时票数 → 回退按开播日期
    expect(
      resolveDefaultVoteSortMode({ phase: "open", showLiveVotes: false })
    ).toBe("airDate");
    // 草稿预览态（phase 解析为 upcoming）按 showLiveVotes 决定
    expect(
      resolveDefaultVoteSortMode({
        phase: "upcoming",
        showLiveVotes: true,
        isPreview: true,
      })
    ).toBe("votes");
    expect(
      resolveDefaultVoteSortMode({
        phase: "upcoming",
        showLiveVotes: false,
        isPreview: true,
      })
    ).toBe("airDate");
    // 截止态固定按最终票数排行，不受 showLiveVotes 影响
    expect(
      resolveDefaultVoteSortMode({ phase: "closed", showLiveVotes: false })
    ).toBe("votes");
    expect(
      resolveDefaultVoteSortMode({ phase: "closed", showLiveVotes: true })
    ).toBe("votes");
    // 尚未开始时默认仍按开播日期
    expect(
      resolveDefaultVoteSortMode({ phase: "upcoming", showLiveVotes: true })
    ).toBe("airDate");
  });

  it("按票数排序同票时按开播日期、导入顺序与 id 稳定排序", () => {
    const options = [
      { id: 11, airDate: "2027-01-20", voteCount: 8, sortOrder: 1 },
      { id: 12, airDate: null, voteCount: 8, sortOrder: 2 },
      { id: 13, airDate: "2027-01-05", voteCount: 8, sortOrder: 3 },
      { id: 14, airDate: "2027-01-05", voteCount: 8, sortOrder: 2 },
      { id: 15, airDate: "2027-01-05", voteCount: 8, sortOrder: 2 },
      { id: 16, airDate: "2027-01-01", voteCount: 2, sortOrder: 0 },
    ];
    expect(sortVoteOptions(options, "votes").map((o) => o.id)).toEqual([
      14, 15, 13, 11, 12, 16,
    ]);
  });

  it("排序、筛选与上限提示", () => {
    const options = [
      { id: 1, title: "星海旅人", bgmid: 11, airDate: "2027-01-10", voteCount: 3, sortOrder: 1, tags: ["科幻"] },
      { id: 2, title: "异世界食堂", bgmid: 22, airDate: "2027-01-02", voteCount: 5, sortOrder: 2, tags: ["美食"] },
      { id: 3, title: "街头乐队", bgmid: 33, airDate: null, voteCount: 1, sortOrder: 3, tags: ["音乐", "科幻"] },
    ];
    expect(sortVoteOptions(options, "airDate").map((o) => o.id)).toEqual([2, 1, 3]);
    expect(sortVoteOptions(options, "votes").map((o) => o.id)).toEqual([2, 1, 3]);
    expect(filterVoteOptions(options, { query: "科幻" }).map((o) => o.id)).toEqual([1, 3]);
    expect(filterVoteOptions(options, { query: "33" }).map((o) => o.id)).toEqual([3]);
    expect(filterVoteOptions(options, { tag: "科幻", onlySelected: true, selectedIds: [3] })).toHaveLength(1);
    expect(extractVoteTags(options, 1)).toEqual(["科幻"]);

    const first = toggleVoteSelection([], 1, 1);
    expect(first.ids).toEqual([1]);
    const blocked = toggleVoteSelection(first.ids, 2, 1);
    expect(blocked.limitReached).toBe(true);
    expect(blocked.ids).toEqual([1]);
    expect(toggleVoteSelection(blocked.ids, 1, 1).ids).toEqual([]);
  });
});

describe("后台投票辅助函数", () => {
  it("buildTopNVoteList 忽略隐藏候选并输出名次、标题、BGM ID 与票数", () => {
    const options = [
      makeAdminOption({ id: 1, title: "未上榜", bgmid: 100, voteCount: 99, hidden: true }),
      makeAdminOption({ id: 2, title: "甲", bgmid: 200, voteCount: 5, airDate: "2027-01-01", sortOrder: 2 }),
      makeAdminOption({ id: 3, title: "乙", bgmid: 300, voteCount: 5, airDate: "2027-01-01", sortOrder: 1 }),
      makeAdminOption({ id: 4, title: "丙", bgmid: 400, voteCount: 8, airDate: "2027-01-02", sortOrder: 3 }),
    ];
    expect(buildTopNVoteList(options, 2)).toBe(
      ["1. 丙（BGM ID: 400） - 8 票", "2. 乙（BGM ID: 300） - 5 票"].join("\n"),
    );
    expect(buildTopNVoteList(options, 0)).toBe("");
    expect(buildTopNVoteList(options, 10).split("\n")).toHaveLength(3);
  });

  it("nextSeasonAfter / suggestNextSeasonVote 顺延赛季且不早于当前季度", () => {
    expect(nextSeasonAfter(2027, 1)).toEqual({ year: 2027, month: 4 });
    expect(nextSeasonAfter(2027, 10)).toEqual({ year: 2028, month: 1 });
    expect(nextSeasonAfter(2027, 11)).toEqual({ year: 2028, month: 1 });

    const jan2027 = new Date(2027, 0, 15, 12, 0, 0);
    expect(suggestNextSeasonVote(null, jan2027)).toEqual({ year: 2027, month: 1 });
    expect(suggestNextSeasonVote({ seasonYear: 2026, seasonMonth: 10 }, jan2027)).toEqual({
      year: 2027,
      month: 1,
    });
    expect(suggestNextSeasonVote({ seasonYear: 2027, seasonMonth: 1 }, jan2027)).toEqual({
      year: 2027,
      month: 4,
    });
    expect(suggestNextSeasonVote({ seasonYear: 2025, seasonMonth: 1 }, jan2027)).toEqual({
      year: 2027,
      month: 1,
    });
  });

  it("草稿期次前台入口使用 preview=1，非草稿保持普通路径", () => {
    expect(buildAdminVoteFrontPath({ id: 7, status: "draft" })).toBe(
      "/vote/7?preview=1"
    );
    expect(buildAdminVoteFrontPath({ id: 7, status: "open" })).toBe("/vote/7");
    expect(buildAdminVoteFrontPath({ id: 7, status: "closed" })).toBe("/vote/7");
  });

  it("parseVoteTagInput 兼容中英文逗号、顿号与换行并去重限量", () => {
    expect(parseVoteTagInput("原创, 奇幻、奇幻\n悬疑，")).toEqual([
      "原创",
      "奇幻",
      "悬疑",
    ]);
    expect(parseVoteTagInput("", 10)).toEqual([]);
    expect(parseVoteTagInput("a,b,c", 2)).toEqual(["a", "b"]);
    expect(parseVoteTagInput("a", 0)).toEqual([]);
  });

  it("标题、默认时间与赛季标签", () => {
    expect(buildDefaultVoteTitle(2027, 1)).toBe("2027年1月冬季新番收录投票");
    expect(seasonMonthLabel(4)).toBe("4 月（春季）");
    const now = new Date("2027-01-01T00:00:00.000Z");
    const times = buildDefaultVoteTimes(now, 14);
    expect(times.startTime).toBe(now.toISOString());
    expect(times.endTime).toBe(new Date(now.getTime() + 14 * 24 * 3600 * 1000).toISOString());
  });

  it("首页投票提醒按 pollId 记录当前会话关闭状态", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };

    expect(homeVoteDismissKey(7)).toBe("vote:home-dismiss:7");
    expect(isHomeVoteDismissed(storage, 7)).toBe(false);
    dismissHomeVote(storage, 7);
    expect(isHomeVoteDismissed(storage, 7)).toBe(true);
    expect(isHomeVoteDismissed(storage, 8)).toBe(false);
    expect(data.get("vote:home-dismiss:7")).toBe("1");
  });

  it("sessionStorage 不可用时关闭状态安全降级", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(isHomeVoteDismissed(broken, 1)).toBe(false);
    expect(() => dismissHomeVote(broken, 1)).not.toThrow();
  });

  it("datetime-local 与展示时间格式化", () => {
    const date = new Date(2027, 0, 5, 9, 7, 0);
    const local = toDateTimeLocalValue(date);
    expect(local).toBe("2027-01-05T09:07");
    const iso = fromDateTimeLocalValue(local);
    expect(iso).toBe(date.toISOString());
    expect(toDateTimeLocalValue(null)).toBe("");
    expect(toDateTimeLocalValue("bad")).toBe("");
    expect(fromDateTimeLocalValue("")).toBe("");
    expect(fromDateTimeLocalValue("not-a-date")).toBe("");
    expect(formatVoteDateTime(date)).toBe("2027-01-05 09:07");
    expect(formatVoteDateTime(null)).toBe("—");
    expect(formatVoteDateTime("bad")).toBe("—");
  });
});
