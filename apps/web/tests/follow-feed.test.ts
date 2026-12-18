import { describe, expect, it } from "vitest";
import type {
  AiringScheduleData,
  AiringScheduleItem,
  FollowFeedAnimeItem,
  FollowFeedData,
} from "@lavaanime/shared";
import { WATCH_DONE_RATIO } from "@lavaanime/shared";
import {
  HOME_FEED_TABS,
  HOME_FEED_TAB_STORAGE_KEY,
  buildFollowFoldSummary,
  buildFollowItemView,
  buildFollowStatusLine,
  buildTodayFoldLabel,
  bucketFollowFeedItems,
  formatFollowHeaderSummary,
  formatTodayHeaderSummary,
  formatWatchPercent,
  getFollowFeedLayout,
  getStoredHomeFeedTab,
  getTodayScheduleLayout,
  getTodaySiteItems,
  getTodayVisibleItems,
  getVisibleFollowItems,
  resolveDefaultHomeFeedTab,
  resolveInitialHomeFeedTab,
  resolveViewportWidth,
  setStoredHomeFeedTab,
} from "../utils/follow-feed";

function makeFollowItem(
  overrides: Partial<FollowFeedAnimeItem> = {}
): FollowFeedAnimeItem {
  return {
    animeId: 1,
    title: "测试番剧",
    poster: null,
    year: "2026年",
    type: "10月秋",
    bgmid: 100,
    followStatus: 1,
    latestEpisode: "3",
    latestEpisodeAt: "2026-12-17T10:00:00.000Z",
    updatedToday: false,
    episodesCount: 3,
    watchedEpisode: "1",
    unwatchedCount: 2,
    progress: null,
    state: "new",
    targetEpisode: "2",
    action: "play",
    airWeekday: 4,
    airTime: "22:00",
    todayPending: false,
    ...overrides,
  };
}

function makeCounts(overrides: Partial<FollowFeedData["counts"]> = {}) {
  return {
    continue: 0,
    new: 0,
    today: 0,
    caughtUp: 0,
    empty: 0,
    unread: 0,
    todayPending: 0,
    ...overrides,
  };
}

function makeScheduleItem(
  overrides: Partial<AiringScheduleItem> = {}
): AiringScheduleItem {
  return {
    bgmid: 1000,
    animeId: 1,
    inSite: true,
    name: "测试番剧",
    originalName: null,
    poster: null,
    ratingScore: 7,
    ratingRank: null,
    weekday: 5,
    airDate: null,
    airTime: "22:00",
    latestEpisode: "3",
    latestUpdatedAt: null,
    updatedToday: false,
    isFollowed: false,
    followStatus: null,
    bangumiUrl: null,
    ...overrides,
  };
}

function makeScheduleData(
  items: AiringScheduleItem[],
  overrides: Partial<AiringScheduleData> = {}
): AiringScheduleData {
  return {
    generatedAt: "2026-12-18T04:00:00.000Z",
    timezone: "Asia/Shanghai",
    today: "2026-12-18",
    season: { year: "2026年", type: "10月秋" },
    stale: false,
    source: "bangumi",
    unscheduled: [],
    days: [
      {
        weekday: 4,
        label: "周四",
        date: "2026-12-17",
        isToday: false,
        items: [makeScheduleItem({ animeId: 99, name: "昨天番" })],
      },
      {
        weekday: 5,
        label: "周五",
        date: "2026-12-18",
        isToday: true,
        items,
      },
    ],
    ...overrides,
  };
}

describe("智能分流默认 Tab", () => {
  it("未登录 / 无 token 默认落到全站近期更新", () => {
    expect(
      resolveDefaultHomeFeedTab({ hasToken: false, authenticated: false, counts: null })
    ).toBe("recent");
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: false,
        authenticated: true,
        counts: makeCounts({ unread: 5, todayPending: 2 }),
      })
    ).toBe("recent");
  });

  it("已登录但登录态失效（authenticated=false）默认近期更新", () => {
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: true,
        authenticated: false,
        counts: makeCounts({ unread: 2 }),
      })
    ).toBe("recent");
  });

  it("已登录但零在看 / 全部追平（unread=0 且 todayPending=0）默认近期更新", () => {
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts(),
      })
    ).toBe("recent");
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts({ caughtUp: 4, today: 0 }),
      })
    ).toBe("recent");
  });

  it("已登录且 unread > 0 默认追番动态，仅有 todayPending 也进追番动态", () => {
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts({ unread: 1 }),
      })
    ).toBe("follow");
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts({ todayPending: 1 }),
      })
    ).toBe("follow");
    expect(
      resolveDefaultHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts({ unread: 2, todayPending: 3 }),
      })
    ).toBe("follow");
  });

  it("counts 缺失时保守回退近期更新", () => {
    expect(
      resolveDefaultHomeFeedTab({ hasToken: true, authenticated: true, counts: null })
    ).toBe("recent");
  });

  it("用户本次会话手动选择过 Tab 时优先恢复用户选择", () => {
    expect(
      resolveInitialHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts({ unread: 5 }),
        storedTab: "recent",
      })
    ).toBe("recent");
    expect(
      resolveInitialHomeFeedTab({
        hasToken: false,
        authenticated: false,
        counts: null,
        storedTab: "follow",
      })
    ).toBe("follow");
    expect(
      resolveInitialHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts(),
        storedTab: "today",
      })
    ).toBe("today");
    expect(
      resolveInitialHomeFeedTab({
        hasToken: true,
        authenticated: true,
        counts: makeCounts({ unread: 3 }),
        storedTab: null,
      })
    ).toBe("follow");
  });

  it("三个分段 Tab 的文案固定为 追番动态 / 全站近期更新 / 今日新番", () => {
    expect(HOME_FEED_TABS.map((tab) => tab.label)).toEqual([
      "追番动态",
      "全站近期更新",
      "今日新番",
    ]);
    expect(HOME_FEED_TABS.map((tab) => tab.key)).toEqual(["follow", "recent", "today"]);
  });
});

describe("sessionStorage 记忆 Tab", () => {
  function makeStorage(initial?: Record<string, string>) {
    const map = new Map<string, string>(Object.entries(initial ?? {}));
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      dump: () => map,
    };
  }

  it("写入后可读出，非法值视为未选择", () => {
    const storage = makeStorage();
    expect(getStoredHomeFeedTab(storage)).toBeNull();
    setStoredHomeFeedTab("today", storage);
    expect(storage.dump().get(HOME_FEED_TAB_STORAGE_KEY)).toBe("today");
    expect(getStoredHomeFeedTab(storage)).toBe("today");
    expect(getStoredHomeFeedTab(makeStorage({ [HOME_FEED_TAB_STORAGE_KEY]: "bogus" }))).toBeNull();
  });

  it("storage 抛错时静默降级", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(getStoredHomeFeedTab(broken)).toBeNull();
    expect(() => setStoredHomeFeedTab("follow", broken)).not.toThrow();
  });

  it("无 storage 且非浏览器环境时安全返回 null", () => {
    expect(getStoredHomeFeedTab(null)).toBeNull();
    expect(() => setStoredHomeFeedTab("follow", null)).not.toThrow();
  });
});

describe("WATCH_DONE_RATIO 与进度百分比", () => {
  it("共享看完阈值固定为 0.85（85%）", () => {
    expect(WATCH_DONE_RATIO).toBe(0.85);
    expect(WATCH_DONE_RATIO).toBeGreaterThanOrEqual(0.85);
    expect(WATCH_DONE_RATIO).toBeLessThan(0.86);
  });

  it("前端断点百分比限定在 1–84，与 85% 看完阈值无缝衔接", () => {
    expect(formatWatchPercent(0)).toBe(1);
    expect(formatWatchPercent(0.001)).toBe(1);
    expect(formatWatchPercent(0.01)).toBe(1);
    expect(formatWatchPercent(0.3)).toBe(30);
    expect(formatWatchPercent(0.5)).toBe(50);
    expect(formatWatchPercent(0.839)).toBe(84);
    expect(formatWatchPercent(0.849)).toBe(84);
    expect(formatWatchPercent(0.85)).toBe(84);
    expect(formatWatchPercent(0.99)).toBe(84);
    expect(formatWatchPercent(Number.NaN)).toBe(1);
    expect(formatWatchPercent(-1)).toBe(1);
  });
});

describe("全断点响应式列数 × 默认行数", () => {
  it("追番动态全断点矩阵整行对齐、limit = columns × rows", () => {
    const cases: Array<[number, string, number, number, number]> = [
      [320, "base", 1, 3, 3],
      [375, "base", 1, 3, 3],
      [639, "base", 1, 3, 3],
      [640, "sm", 2, 2, 4],
      [767, "sm", 2, 2, 4],
      [768, "md", 2, 3, 6],
      [1023, "md", 2, 3, 6],
      [1024, "lg", 3, 2, 6],
      [1279, "lg", 3, 2, 6],
      [1280, "xl", 3, 3, 9],
      [1535, "xl", 3, 3, 9],
      [1536, "2xl", 4, 2, 8],
      [1920, "2xl", 4, 2, 8],
      [2560, "2xl", 4, 2, 8],
    ];
    for (const [width, breakpoint, columns, rows, limit] of cases) {
      const layout = getFollowFeedLayout(width);
      expect(layout.breakpoint, `宽 ${width}`).toBe(breakpoint);
      expect(layout.columns, `宽 ${width}`).toBe(columns);
      expect(layout.rows, `宽 ${width}`).toBe(rows);
      expect(layout.limit, `宽 ${width}`).toBe(columns * rows);
      expect(layout.limit % layout.columns, `宽 ${width} 不留孤卡`).toBe(0);
      expect(layout.horizontal).toBe(false);
    }
  });

  it("今日新番全断点矩阵：手机横滑不截断，其余列数 × 2 行整行对齐", () => {
    const cases: Array<[number, string, number, number, number, boolean]> = [
      [320, "base", 1, 0, 0, true],
      [375, "base", 1, 0, 0, true],
      [639, "base", 1, 0, 0, true],
      [640, "sm", 3, 2, 6, false],
      [767, "sm", 3, 2, 6, false],
      [768, "md", 4, 2, 8, false],
      [1023, "md", 4, 2, 8, false],
      [1024, "lg", 4, 2, 8, false],
      [1279, "lg", 4, 2, 8, false],
      [1280, "xl", 5, 2, 10, false],
      [1535, "xl", 5, 2, 10, false],
      [1536, "2xl", 5, 2, 10, false],
      [1920, "2xl", 5, 2, 10, false],
    ];
    for (const [width, breakpoint, columns, rows, limit, horizontal] of cases) {
      const layout = getTodayScheduleLayout(width);
      expect(layout.breakpoint, `宽 ${width}`).toBe(breakpoint);
      expect(layout.columns, `宽 ${width}`).toBe(columns);
      expect(layout.rows, `宽 ${width}`).toBe(rows);
      expect(layout.limit, `宽 ${width}`).toBe(limit);
      expect(layout.horizontal, `宽 ${width}`).toBe(horizontal);
      if (!horizontal) {
        expect(layout.limit, `宽 ${width} 整行倍数`).toBe(layout.columns * 2);
        expect(layout.limit % layout.columns).toBe(0);
      }
    }
  });

  it("视口宽度解析：useWindowSize 初始 0 / 非法值回退到可用宽度", () => {
    expect(resolveViewportWidth(1440)).toBe(1440);
    expect(resolveViewportWidth(0, 1280)).toBe(1280);
    expect(resolveViewportWidth(Number.NaN, 1440)).toBe(1440);
    expect(resolveViewportWidth(null, 375)).toBe(375);
    expect(resolveViewportWidth(-10, 768)).toBe(768);
  });
});

describe("追番动态分组、折叠摘要与可见条数", () => {
  it("按状态分桶", () => {
    const items = [
      makeFollowItem({ animeId: 1, state: "continue" }),
      makeFollowItem({ animeId: 2, state: "new" }),
      makeFollowItem({ animeId: 3, state: "today" }),
      makeFollowItem({ animeId: 4, state: "caughtUp" }),
      makeFollowItem({ animeId: 5, state: "empty" }),
    ];
    const buckets = bucketFollowFeedItems(items);
    expect(buckets.primary.map((item) => item.animeId)).toEqual([1, 2, 3]);
    expect(buckets.caughtUp.map((item) => item.animeId)).toEqual([4]);
    expect(buckets.empty.map((item) => item.animeId)).toEqual([5]);
  });

  it("收起状态只露出 limit 条，展开显示全部主列表", () => {
    const items = [1, 2, 3, 4, 5, 6, 7].map((animeId) =>
      makeFollowItem({
        animeId,
        state: animeId <= 5 ? "continue" : animeId === 6 ? "today" : "caughtUp",
      })
    );
    const buckets = bucketFollowFeedItems(items);
    expect(
      getVisibleFollowItems(buckets, { limit: 3, showAll: false }).map((item) => item.animeId)
    ).toEqual([1, 2, 3]);
    expect(
      getVisibleFollowItems(buckets, { limit: 3, showAll: true }).map((item) => item.animeId)
    ).toEqual([1, 2, 3, 4, 5, 6]);
    expect(getVisibleFollowItems(buckets, { limit: 0, showAll: false })).toEqual([]);
  });

  it("折叠摘要收纳隐藏动态 + 今日待更新 + 已追平 + 暂无资源", () => {
    const items = [
      makeFollowItem({ animeId: 1, state: "continue" }),
      makeFollowItem({ animeId: 2, state: "continue" }),
      makeFollowItem({ animeId: 3, state: "new" }),
      makeFollowItem({ animeId: 4, state: "today" }),
      makeFollowItem({ animeId: 5, state: "today" }),
      makeFollowItem({ animeId: 6, state: "caughtUp" }),
      makeFollowItem({ animeId: 7, state: "caughtUp" }),
      makeFollowItem({ animeId: 8, state: "empty" }),
    ];
    const buckets = bucketFollowFeedItems(items);
    const summary = buildFollowFoldSummary(buckets, 3);
    expect(summary.hiddenPrimary.map((item) => item.animeId)).toEqual([4, 5]);
    expect(summary.hiddenUnreadCount).toBe(0);
    expect(summary.hiddenTodayCount).toBe(2);
    expect(summary.caughtUpCount).toBe(2);
    expect(summary.emptyCount).toBe(1);
    expect(summary.hasFold).toBe(true);
    expect(summary.label).toBe("2 部今日待更新 · 已追平 2 部 · 暂无资源 1 部");

    const summary2 = buildFollowFoldSummary(bucketFollowFeedItems(items.slice(0, 5)), 2);
    expect(summary2.hiddenUnreadCount).toBe(1);
    expect(summary2.hiddenTodayCount).toBe(2);
    expect(summary2.label).toBe("还有 1 部有新动态 · 2 部今日待更新");
    expect(buildFollowFoldSummary(bucketFollowFeedItems(items.slice(0, 3)), 6)).toMatchObject({
      hasFold: false,
      label: "",
    });
  });

  it("主列表为空且全部追平时只给紧凑一行提示", () => {
    const buckets = bucketFollowFeedItems([
      makeFollowItem({ animeId: 1, state: "caughtUp" }),
      makeFollowItem({ animeId: 2, state: "caughtUp" }),
    ]);
    expect(buildFollowStatusLine(buckets)).toBe("追的 2 部都追平啦");
    const emptyBuckets = bucketFollowFeedItems([
      makeFollowItem({ animeId: 1, state: "empty" }),
      makeFollowItem({ animeId: 2, state: "empty" }),
    ]);
    expect(buildFollowStatusLine(emptyBuckets)).toBe("追的 2 部站内暂无正片资源");
    const withPrimary = bucketFollowFeedItems([
      makeFollowItem({ animeId: 1, state: "new" }),
      makeFollowItem({ animeId: 2, state: "caughtUp" }),
    ]);
    expect(buildFollowStatusLine(withPrimary)).toBeNull();
    expect(buildFollowStatusLine(bucketFollowFeedItems([]))).toBeNull();
  });

  it("顶部摘要大白话文案", () => {
    const base = {
      authenticated: true,
      generatedAt: "2026-12-18T00:00:00.000Z",
      timezone: "Asia/Shanghai" as const,
      today: "2026-12-18",
      items: [],
    };
    expect(formatFollowHeaderSummary(null)).toBe("");
    expect(
      formatFollowHeaderSummary({ ...base, authenticated: false, counts: makeCounts({ unread: 2 }) })
    ).toBe("");
    expect(
      formatFollowHeaderSummary({ ...base, counts: makeCounts({ caughtUp: 2 }) })
    ).toBe("还没有追番");
    expect(
      formatFollowHeaderSummary({
        ...base,
        counts: makeCounts({ caughtUp: 2 }),
        items: [makeFollowItem({ state: "caughtUp" })],
      })
    ).toBe("已全部追平");
    expect(
      formatFollowHeaderSummary({ ...base, counts: makeCounts({ unread: 3 }) })
    ).toBe("待看 3 部");
    expect(
      formatFollowHeaderSummary({ ...base, counts: makeCounts({ todayPending: 2 }) })
    ).toBe("今日待播 2 部");
    expect(
      formatFollowHeaderSummary({ ...base, counts: makeCounts({ unread: 2, todayPending: 1 }) })
    ).toBe("待看 2 部 · 今日待播 1 部");
  });
});

describe("追番卡片视图文案与跳转目标集", () => {
  it("continue：带续播断点、百分比、未看话数与继续看 CTA", () => {
    const item = makeFollowItem({
      state: "continue",
      progress: { episode: "2", currentTime: 360, totalTime: 1200, ratio: 0.3 },
      targetEpisode: "2",
      latestEpisode: "3",
      unwatchedCount: 2,
      action: "resume",
      watchedEpisode: "1",
    });
    const view = buildFollowItemView(item);
    expect(view).toMatchObject({
      metaText: "更新至第 3 话",
      badgeText: "2 话未看",
      badgeTone: "blue",
      percent: 30,
      ctaText: "继续看第 2 话",
      ctaTone: "primary",
      showPlayIcon: true,
      to: { animeId: 1, episode: "2" },
    });
  });

  it("continue 无 progress 时回退 targetEpisode 且不带百分比", () => {
    const view = buildFollowItemView(
      makeFollowItem({
        state: "continue",
        progress: null,
        targetEpisode: "4",
        unwatchedCount: 1,
      })
    );
    expect(view.percent).toBeNull();
    expect(view.ctaText).toBe("继续看第 4 话");
    expect(view.to.episode).toBe("4");
  });

  it("new：区分从未看过与已看过部分", () => {
    const never = buildFollowItemView(
      makeFollowItem({
        state: "new",
        watchedEpisode: null,
        targetEpisode: "1",
        unwatchedCount: 3,
      })
    );
    expect(never).toMatchObject({
      metaText: "更新至第 3 话",
      badgeText: "共 3 话未看",
      ctaText: "从第 1 话开始看",
      to: { animeId: 1, episode: "1" },
      showPlayIcon: true,
    });
    expect(never.percent).toBeNull();
    const partial = buildFollowItemView(
      makeFollowItem({
        state: "new",
        watchedEpisode: "2",
        targetEpisode: "3",
        unwatchedCount: 1,
      })
    );
    expect(partial).toMatchObject({
      badgeText: "1 话未看",
      ctaText: "看第 3 话",
      to: { animeId: 1, episode: "3" },
    });
  });

  it("new 无 targetEpisode 时退化为查看详情", () => {
    const view = buildFollowItemView(
      makeFollowItem({ state: "new", targetEpisode: null, watchedEpisode: null, unwatchedCount: 2 })
    );
    expect(view).toMatchObject({
      ctaText: "查看详情",
      ctaTone: "secondary",
      showPlayIcon: false,
      to: { animeId: 1, episode: null },
    });
  });

  it("today：今日放送提醒与详情跳转", () => {
    const view = buildFollowItemView(
      makeFollowItem({
        state: "today",
        todayPending: true,
        airTime: "22:00",
        targetEpisode: null,
        progress: null,
        latestEpisode: "2",
      })
    );
    expect(view).toMatchObject({
      metaText: "更新至第 2 话",
      badgeText: "今日 22:00 放送",
      badgeTone: "amber",
      percent: null,
      ctaText: "查看详情",
      ctaTone: "secondary",
      to: { animeId: 1, episode: null },
      showPlayIcon: false,
    });
    expect(buildFollowItemView(makeFollowItem({ state: "today", airTime: null })).badgeText).toBe(
      "今日放送"
    );
  });

  it("caughtUp 与 empty 的文案", () => {
    const caughtUp = buildFollowItemView(
      makeFollowItem({
        state: "caughtUp",
        latestEpisode: "5",
        targetEpisode: null,
        watchedEpisode: "5",
        unwatchedCount: 0,
      })
    );
    expect(caughtUp).toMatchObject({
      metaText: "已更至第 5 话",
      badgeText: "已追平",
      badgeTone: "gray",
      percent: null,
      ctaText: "查看详情",
      to: { animeId: 1, episode: null },
      showPlayIcon: false,
    });
    const empty = buildFollowItemView(
      makeFollowItem({
        state: "empty",
        latestEpisode: null,
        targetEpisode: null,
        watchedEpisode: null,
        unwatchedCount: 0,
        episodesCount: 0,
      })
    );
    expect(empty).toMatchObject({
      metaText: "站内暂无正片",
      badgeText: "暂无资源",
      badgeTone: "gray",
      ctaText: "查看详情",
      to: { animeId: 1, episode: null },
    });
  });
});

describe("今日新番筛选、折叠与摘要", () => {
  it("优先取 isToday 的当天条目，并只保留站内可看番剧", () => {
    const data = makeScheduleData([
      makeScheduleItem({ animeId: 1, name: "站内 A", inSite: true }),
      makeScheduleItem({ animeId: null, bgmid: 2, name: "仅 BGM", inSite: false }),
      makeScheduleItem({ animeId: 3, name: "站内 B", inSite: true }),
    ]);
    const today = getTodaySiteItems(data);
    expect(today.map((item) => item.name)).toEqual(["站内 A", "站内 B"]);
    expect(getTodaySiteItems(null)).toEqual([]);
  });

  it("无 isToday 标记时按 today 日期匹配", () => {
    const data = makeScheduleData([makeScheduleItem({ animeId: 5, name: "今日番" })], {
      days: [
        {
          weekday: 5,
          label: "周五",
          date: "2026-12-18",
          isToday: false,
          items: [makeScheduleItem({ animeId: 5, name: "今日番" })],
        },
      ],
    });
    expect(getTodaySiteItems(data).map((item) => item.animeId)).toEqual([5]);
  });

  it("手机横滑不截断，网格默认按 limit 截断，展开后显示全部", () => {
    const items = Array.from({ length: 12 }, (_, index) =>
      makeScheduleItem({ animeId: index + 1, name: `番剧 ${index + 1}` })
    );
    const mobile = getTodayScheduleLayout(375);
    expect(getTodayVisibleItems(items, mobile, false)).toHaveLength(12);
    expect(buildTodayFoldLabel(items.length, mobile)).toBeNull();

    const desktop = getTodayScheduleLayout(1440);
    expect(desktop.limit).toBe(10);
    expect(getTodayVisibleItems(items, desktop, false)).toHaveLength(10);
    expect(getTodayVisibleItems(items, desktop, true)).toHaveLength(12);
    expect(buildTodayFoldLabel(items.length, desktop)).toBe("展开全部今日 12 部");
    expect(buildTodayFoldLabel(10, desktop)).toBeNull();
    expect(buildTodayFoldLabel(9, desktop)).toBeNull();
  });

  it("今日新番顶部摘要", () => {
    const data = makeScheduleData([
      makeScheduleItem({ animeId: 1, inSite: true }),
      makeScheduleItem({ animeId: 2, inSite: true }),
      makeScheduleItem({ animeId: null, bgmid: 3, inSite: false }),
    ]);
    expect(formatTodayHeaderSummary(data)).toBe("今日站内 2 部可看");
    expect(formatTodayHeaderSummary(makeScheduleData([]))).toBe("今日暂无站内更新");
    expect(formatTodayHeaderSummary(null)).toBe("");
  });
});