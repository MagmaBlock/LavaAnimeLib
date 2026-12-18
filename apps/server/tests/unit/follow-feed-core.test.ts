import { describe, expect, it } from "vitest";
import { WATCH_DONE_RATIO } from "@lavaanime/shared";
import {
  computeSiteEpisodeSet,
  type RawEpisodeFile,
  type SiteEpisodeEntry,
} from "../../services/v2/anime/airing-schedule-core.js";
import {
  aggregateAnimeProgress,
  buildFollowFeedCounts,
  buildFollowFeedItem,
  canonicalizeHistoryEpisode,
  compareFollowFeedItems,
  sortFollowFeedItems,
  type FollowFeedHistoryRowInput,
} from "../../services/v2/anime/follow-feed-core.js";

function episodeFile(
  name: string,
  relativePath: string,
  firstSeenAt: number | null
): RawEpisodeFile {
  return { name, relativePath, firstSeenAt };
}

function historyRow(
  overrides: Partial<FollowFeedHistoryRowInput> = {}
): FollowFeedHistoryRowInput {
  return {
    id: 1,
    fileName: "[Sub] Anime - 01 [1080P].mp4",
    episode: "1",
    currentTime: 600,
    totalTime: 1200,
    watchMethod: "web",
    lastReportTime: 1_000,
    ...overrides,
  };
}

const DAY_START = Date.parse("2026-12-17T16:00:00.000Z");
const DAY_END = DAY_START + 24 * 60 * 60 * 1000;
const TODAY_MS = DAY_START + 12 * 60 * 60 * 1000;

function buildItemInput(overrides: Record<string, unknown> = {}) {
  return {
    animeId: 101,
    title: "测试番剧",
    poster: "https://example.com/poster.jpg",
    year: "2026年",
    type: "10月秋",
    bgmid: 123456,
    episodes: [
      { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 5 * 86_400_000 },
      { episode: "2", numeric: 2, firstSeenAt: TODAY_MS - 4 * 86_400_000 },
    ] as SiteEpisodeEntry[],
    history: [] as FollowFeedHistoryRowInput[],
    episodeStart: null,
    eps: null,
    airWeekday: 5 as const,
    airTime: "23:00",
    todayWeekday: 5 as const,
    dayStartMs: DAY_START,
    dayEndMs: DAY_END,
    ...overrides,
  };
}

describe("shared 观看完成阈值", () => {
  it("WATCH_DONE_RATIO 固定为 0.85", () => {
    expect(WATCH_DONE_RATIO).toBe(0.85);
  });
});

describe("computeSiteEpisodeSet", () => {
  it("按相对路径去重、同集多字幕组取最早入库时间，并按集号升序返回", () => {
    const files = [
      episodeFile("E03.mp4", "E03.mp4", TODAY_MS),
      episodeFile("E01.mp4", "E01.mp4", TODAY_MS - 2000),
      episodeFile("E01.mp4", "v2/E01.mp4", TODAY_MS - 5000),
      episodeFile("E01.mkv", "E01.mkv", TODAY_MS - 1000),
      episodeFile("E02.mp4", "E02.mp4", null),
    ];
    const set = computeSiteEpisodeSet(files, { episodeStart: null, eps: 12 });
    expect(set.episodes).toEqual([
      { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 5000 },
      { episode: "2", numeric: 2, firstSeenAt: null },
      { episode: "3", numeric: 3, firstSeenAt: TODAY_MS },
    ]);
    expect(set.latestEpisode).toBe("3");
    expect(set.latestUpdatedAt).toBe(TODAY_MS);
  });

  it("eps=1 且文件名无集号时归入单集条目 01", () => {
    const set = computeSiteEpisodeSet(
      [episodeFile("Movie [1080P].mkv", "Movie [1080P].mkv", TODAY_MS)],
      { episodeStart: null, eps: 1 }
    );
    expect(set.episodes).toEqual([
      { episode: "01", numeric: 1, firstSeenAt: TODAY_MS },
    ]);
  });

  it("忽略特典目录与非视频文件", () => {
    const set = computeSiteEpisodeSet(
      [
        episodeFile("SP/01.mp4", "SP/01.mp4", TODAY_MS),
        episodeFile("特典/01.mp4", "特典/01.mp4", TODAY_MS),
        episodeFile("NCOP01.mkv", "NCOP01.mkv", TODAY_MS),
        episodeFile("sub.ass", "sub.ass", TODAY_MS),
      ],
      { episodeStart: null, eps: 12 }
    );
    expect(set.episodes).toEqual([]);
  });
});

describe("canonicalizeHistoryEpisode", () => {
  it("episode_start > 1 时优先用 fileName 归一化到绝对集号", () => {
    const canonical = canonicalizeHistoryEpisode(
      { fileName: "[Sub] Anime S02E02 [1080P].mp4", episode: null },
      { episodeStart: 13, eps: 24 }
    );
    expect(canonical).toEqual({ episode: "14", numeric: 14 });
  });

  it("fileName 解析失败时回退 episode，并兼容双编号", () => {
    expect(
      canonicalizeHistoryEpisode(
        { fileName: "weird-name.mp4", episode: "5/53" },
        { episodeStart: 49, eps: 53 }
      )
    ).toEqual({ episode: "53", numeric: 53 });
    // 双编号无法对应时按单编号规则兜底取 A
    expect(
      canonicalizeHistoryEpisode(
        { fileName: "weird-name.mp4", episode: "5/53" },
        { episodeStart: null, eps: 53 }
      )
    ).toEqual({ episode: "5", numeric: 5 });
  });

  it("特典与非正片历史返回 null", () => {
    expect(
      canonicalizeHistoryEpisode(
        { fileName: "SP01.mp4", episode: "1" },
        { episodeStart: null, eps: 12 }
      )
    ).toBeNull();
    expect(
      canonicalizeHistoryEpisode(
        { fileName: "NCOP01.mkv", episode: "1" },
        { episodeStart: null, eps: 12 }
      )
    ).toBeNull();
  });
});

describe("aggregateAnimeProgress（85% 统一阈值）", () => {
  const info = { episodeStart: null, eps: 12 };

  it("ratio >= 0.85 视为已看完；0 < ratio < 0.85 视为待续播断点", () => {
    const finished = aggregateAnimeProgress(
      [
        historyRow({
          episode: "1",
          currentTime: 850,
          totalTime: 1000,
        }),
      ],
      info
    );
    expect(finished.watchedEpisode).toBe("1");
    expect(finished.highestWatchedNumeric).toBe(1);
    expect(finished.partial).toBeNull();

    const partial = aggregateAnimeProgress(
      [
        historyRow({
          episode: "1",
          currentTime: 849,
          totalTime: 1000,
        }),
      ],
      info
    );
    expect(partial.watchedEpisode).toBeNull();
    expect(partial.highestWatchedNumeric).toBe(0);
    expect(partial.partial).toMatchObject({
      episode: "1",
      numeric: 1,
      currentTime: 849,
      totalTime: 1000,
    });
    expect(partial.partial!.ratio).toBeCloseTo(0.849, 5);
  });

  it("外部播放器无进度行仍视为已看完", () => {
    const result = aggregateAnimeProgress(
      [
        historyRow({
          episode: "3",
          fileName: "[Sub] Anime - 03 [1080P].mp4",
          currentTime: null,
          totalTime: null,
          watchMethod: "alist",
        }),
      ],
      info
    );
    expect(result.watchedEpisode).toBe("3");
    expect(result.highestWatchedNumeric).toBe(3);
    expect(result.partial).toBeNull();
  });

  it("同一集多条记录取最近一条，有进度记录优先于外部记录", () => {
    const result = aggregateAnimeProgress(
      [
        historyRow({
          id: 1,
          episode: "2",
          fileName: null,
          currentTime: 200,
          totalTime: 1000,
          lastReportTime: 1000,
        }),
        historyRow({
          id: 2,
          episode: "2",
          fileName: null,
          currentTime: 900,
          totalTime: 1000,
          lastReportTime: 2000,
        }),
      ],
      info
    );
    expect(result.highestWatchedNumeric).toBe(2);
    expect(result.partial).toBeNull();
  });

  it("续播断点取高于最高已看完集里集号最大的一集，忽略更早的重看进度", () => {
    const result = aggregateAnimeProgress(
      [
        historyRow({
          id: 1,
          episode: "1",
          fileName: null,
          currentTime: 950,
          totalTime: 1000,
        }),
        historyRow({
          id: 2,
          episode: "3",
          fileName: null,
          currentTime: 500,
          totalTime: 1000,
          lastReportTime: 2000,
        }),
        historyRow({
          id: 3,
          episode: "5",
          fileName: null,
          currentTime: 300,
          totalTime: 1000,
          lastReportTime: 1500,
        }),
        historyRow({
          id: 4,
          episode: "2",
          fileName: null,
          currentTime: 100,
          totalTime: 1000,
          lastReportTime: 3000,
        }),
      ],
      info
    );
    expect(result.highestWatchedNumeric).toBe(1);
    expect(result.partial).toMatchObject({ episode: "5", numeric: 5, currentTime: 300 });
  });

  it("断点集不在站内正片中时忽略", () => {
    const result = aggregateAnimeProgress(
      [
        historyRow({
          episode: "9",
          fileName: null,
          currentTime: 300,
          totalTime: 1000,
        }),
      ],
      { ...info, availableNumerics: new Set([1, 2, 3]) }
    );
    expect(result.partial).toBeNull();
  });

  it("episode_start > 1 时历史集号归一化后与站内集对齐", () => {
    const result = aggregateAnimeProgress(
      [
        historyRow({
          fileName: "[Sub] Anime S02E01 [1080P].mp4",
          episode: "1",
          currentTime: 500,
          totalTime: 1000,
        }),
      ],
      { episodeStart: 13, eps: 24, availableNumerics: new Set([13, 14]) }
    );
    expect(result.partial).toMatchObject({ episode: "13", numeric: 13 });
  });
});

describe("buildFollowFeedItem 状态与今日待更新", () => {
  it("从未看过且有站内正片 → new，直跳第一集", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        history: [],
        episodes: [
          { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 1000 },
          { episode: "2", numeric: 2, firstSeenAt: TODAY_MS },
        ],
      })
    );
    expect(item.state).toBe("new");
    expect(item.action).toBe("play");
    expect(item.targetEpisode).toBe("1");
    expect(item.unwatchedCount).toBe(2);
    expect(item.progress).toBeNull();
  });

  it("最新话今天入库且未看完 → new 且 todayPending=false", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: [
          { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 5000 },
          { episode: "2", numeric: 2, firstSeenAt: TODAY_MS },
        ],
      })
    );
    expect(item.state).toBe("new");
    expect(item.updatedToday).toBe(true);
    expect(item.todayPending).toBe(false);
    expect(item.latestEpisodeAt).toBe(new Date(TODAY_MS).toISOString());
  });

  it("0 < ratio < 0.85 → continue，带断点并直跳续播集", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: [
          { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 5000 },
          { episode: "2", numeric: 2, firstSeenAt: TODAY_MS - 4000 },
          { episode: "3", numeric: 3, firstSeenAt: TODAY_MS - 3000 },
        ],
        history: [
          historyRow({
            episode: "2",
            fileName: null,
            currentTime: 300,
            totalTime: 1000,
          }),
        ],
      })
    );
    expect(item.state).toBe("continue");
    expect(item.action).toBe("resume");
    expect(item.targetEpisode).toBe("2");
    expect(item.unwatchedCount).toBe(3);
    expect(item.progress).toMatchObject({ episode: "2", currentTime: 300, totalTime: 1000 });
    expect(item.progress!.ratio).toBeCloseTo(0.3, 5);
  });

  it("已看完第一集、第二集未看 → new，直跳第二集", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: [
          { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 5000 },
          { episode: "2", numeric: 2, firstSeenAt: TODAY_MS - 4000 },
        ],
        history: [
          historyRow({
            episode: "1",
            fileName: null,
            currentTime: 900,
            totalTime: 1000,
          }),
        ],
      })
    );
    expect(item.state).toBe("new");
    expect(item.watchedEpisode).toBe("1");
    expect(item.targetEpisode).toBe("2");
    expect(item.unwatchedCount).toBe(1);
  });

  it("全部追平且非今日放送 → caughtUp", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: [
          { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 5000 },
          { episode: "2", numeric: 2, firstSeenAt: TODAY_MS - 4000 },
        ],
        history: [
          historyRow({ episode: "2", fileName: null, currentTime: 900, totalTime: 1000 }),
        ],
        airWeekday: 4,
      })
    );
    expect(item.state).toBe("caughtUp");
    expect(item.action).toBe("detail");
    expect(item.unwatchedCount).toBe(0);
    expect(item.todayPending).toBe(false);
  });

  it("今日放送但今日尚未入库 → todayPending=true，全追平时 state=today", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: [
          { episode: "1", numeric: 1, firstSeenAt: TODAY_MS - 2 * 86_400_000 },
          { episode: "2", numeric: 2, firstSeenAt: TODAY_MS - 86_400_000 },
        ],
        history: [
          historyRow({ episode: "2", fileName: null, currentTime: 900, totalTime: 1000 }),
        ],
        airWeekday: 5,
      })
    );
    expect(item.todayPending).toBe(true);
    expect(item.state).toBe("today");
    expect(item.action).toBe("detail");
  });

  it("站内无正片 → empty，今日放送时进入 today", () => {
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: [],
        history: [],
        airWeekday: 5,
      })
    );
    expect(item.state).toBe("today");
    expect(item.todayPending).toBe(true);
    expect(item.latestEpisode).toBeNull();

    const empty = buildFollowFeedItem(
      buildItemInput({ episodes: [], history: [], airWeekday: null })
    );
    expect(empty.state).toBe("empty");
    expect(empty.todayPending).toBe(false);
  });

  it("episode_start > 1 的跨季番：站内 13/14 集 + 历史 1 → 归一化为已看 13，直跳 14", () => {
    const set = computeSiteEpisodeSet(
      [
        episodeFile(
          "[Sub] Anime S02E01 [1080P].mp4",
          "[Sub] Anime S02E01 [1080P].mp4",
          TODAY_MS - 3000
        ),
        episodeFile(
          "[Sub] Anime S02E02 [1080P].mp4",
          "[Sub] Anime S02E02 [1080P].mp4",
          TODAY_MS - 2000
        ),
      ],
      { episodeStart: 13, eps: 24 }
    );
    const item = buildFollowFeedItem(
      buildItemInput({
        episodes: set.episodes,
        episodeStart: 13,
        eps: 24,
        history: [
          historyRow({
            fileName: "[Sub] Anime S02E01 [1080P].mp4",
            episode: "1",
            currentTime: 900,
            totalTime: 1000,
          }),
        ],
      })
    );
    expect(set.episodes.map((ep) => ep.episode)).toEqual(["13", "14"]);
    expect(item.watchedEpisode).toBe("13");
    expect(item.state).toBe("new");
    expect(item.targetEpisode).toBe("14");
  });
});

describe("排序与计数", () => {
  it("按 continue/new → today → caughtUp → empty 分组排序，组内最新更新优先", () => {
    const base = {
      title: "x",
      poster: null,
      year: "2026年",
      type: "10月秋",
      bgmid: null,
      followStatus: 1 as const,
      latestEpisode: null,
      latestEpisodeAt: null,
      updatedToday: false,
      episodesCount: 0,
      watchedEpisode: null,
      unwatchedCount: 0,
      progress: null,
      targetEpisode: null,
      action: "detail" as const,
      airWeekday: 5,
      airTime: null,
      todayPending: false,
    };
    const items = [
      { ...base, animeId: 1, state: "empty" as const },
      { ...base, animeId: 2, state: "caughtUp" as const, latestEpisodeAt: "2026-12-15T00:00:00.000Z" },
      { ...base, animeId: 3, state: "today" as const, todayPending: true, airTime: "23:30" },
      { ...base, animeId: 4, state: "today" as const, todayPending: true, airTime: "20:00" },
      { ...base, animeId: 5, state: "new" as const, latestEpisodeAt: "2026-12-16T00:00:00.000Z" },
      { ...base, animeId: 6, state: "continue" as const, latestEpisodeAt: "2026-12-17T00:00:00.000Z" },
    ];
    const sorted = sortFollowFeedItems(items);
    expect(sorted.map((item) => item.animeId)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(compareFollowFeedItems(sorted[0]!, sorted[1]!)).toBeLessThan(0);

    const counts = buildFollowFeedCounts(sorted);
    expect(counts).toEqual({
      continue: 1,
      new: 1,
      today: 2,
      caughtUp: 1,
      empty: 1,
      unread: 2,
      todayPending: 2,
    });
  });
});