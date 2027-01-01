import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { eq, inArray } from "drizzle-orm";

const mocks = vi.hoisted(() => ({
  match: vi.fn(),
  search: vi.fn(),
  bangumi: vi.fn(),
  comments: vi.fn(),
  probe: vi.fn(),
}));

vi.mock("../../common/api-clients/dandanplay.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../common/api-clients/dandanplay.js")
    >();
  return {
    ...actual,
    matchDandanplayFile: mocks.match,
    searchDandanplayAnime: mocks.search,
    getDandanplayBangumi: mocks.bangumi,
    getDandanplayComments: mocks.comments,
    probeDandanplayConnection: mocks.probe,
  };
});

import cache from "../../common/cache.js";
import { db } from "../../common/database/connection.js";
import { anime } from "../../common/database/schema/anime.js";
import { settings } from "../../common/database/schema/settings.js";
import {
  DanmakuDisabledError,
  DanmakuEpisodeGoneError,
  DanmakuNotConfiguredError,
  DanmakuRateLimitError,
  DanmakuUpstreamError,
  setDandanplayCredentials,
  type DdpBangumiDetail,
  type DdpEpisode,
  type DdpSearchAnime,
} from "../../common/api-clients/dandanplay.js";
import {
  DANMAKU_SETTINGS_KEY,
  LEGACY_DANMAKU_SETTINGS_KEY,
  refreshDanmakuSettings,
  updateDanmakuSettings,
} from "../../services/v2/anime/danmaku-settings.js";
import {
  findEpisodeInDetail,
  getDanmakuComments,
  getDanmakuContext,
  issueEpisodeToken,
  listDanmakuPoolCandidates,
  listDanmakuPoolEpisodes,
  matchDanmakuPool,
  verifyEpisodeToken,
} from "../../services/v2/anime/danmaku.js";
import type { DanmakuSettingsInput } from "@lavaanime/shared";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

function cacheEntry(key: string) {
  return (cache.dandanplay as Record<string, { data?: unknown; expirationTime?: Date }> | undefined)?.[key];
}

async function clearSettingsRows(): Promise<void> {
  await db
    .delete(settings)
    .where(
      inArray(settings.key, [
        DANMAKU_SETTINGS_KEY,
        LEGACY_DANMAKU_SETTINGS_KEY,
      ]),
    );
}

async function configureSelfHosted(
  extra: Partial<DanmakuSettingsInput> = {},
): Promise<void> {
  await updateDanmakuSettings({
    enabled: true,
    baseUrl: "http://127.0.0.1:9321/my-token",
    appId: "",
    appSecret: "",
    clearAppSecret: true,
    chConvert: 0,
    cacheTtlMinutes: 30,
  });
  if (Object.keys(extra).length > 0) {
    await updateDanmakuSettings(extra);
  }
}

async function configureOfficial(): Promise<void> {
  await updateDanmakuSettings({
    enabled: true,
    baseUrl: "https://api.dandanplay.net",
    appId: "test-app",
    appSecret: "test-secret",
    chConvert: 0,
    cacheTtlMinutes: 30,
  });
}

function mockStrategyASuccess(episodeTitle = "第1话 开始") {
  mocks.match.mockResolvedValue({
    isMatched: true,
    matches: [
      {
        episodeId: "2001",
        animeId: "20",
        animeTitle: "测试番剧A (2024)【动漫】from bahamut",
        episodeTitle,
      },
    ],
  });
}

function candidate(overrides: Partial<DdpSearchAnime> = {}): DdpSearchAnime {
  return {
    animeId: "20",
    animeTitle: "测试番剧A (2024)【动漫】from bahamut",
    startDate: "2024-01-01T00:00:00+08:00",
    episodeCount: 12,
    aliases: [],
    ...overrides,
  };
}

function detail(overrides: Partial<DdpBangumiDetail> = {}): DdpBangumiDetail {
  return {
    animeId: "20",
    animeTitle: "测试番剧A (2024)【动漫】from bahamut",
    bangumiUrl: "https://bgm.tv/subject/123456",
    episodes: [
      { episodeId: "2001", episodeNumber: "1", episodeTitle: "第1话 开始" },
      { episodeId: "2002", episodeNumber: "02", episodeTitle: "第2话 继续" },
    ],
    ...overrides,
  };
}

async function obtainToken(episode = "1", episodeTitle = "第1话 开始") {
  mockStrategyASuccess(episodeTitle);
  const result = await matchDanmakuPool(1, episode);
  expect(result.available).toBe(true);
  return result.pool!.token;
}

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
  mocks.search.mockResolvedValue([]);
  mocks.bangumi.mockResolvedValue(null);
  mocks.comments.mockResolvedValue([]);
  mocks.probe.mockResolvedValue({
    ok: true,
    message: "ok",
    latencyMs: 1,
    upstreamMode: "self_hosted",
  });
  setDandanplayCredentials(null);
  await clearSettingsRows();
  cache.dandanplay = {};
  await refreshDanmakuSettings(true);
});

afterEach(async () => {
  await db
    .update(anime)
    .set({
      episode_start: null,
      name: "测试番剧E BDRip",
      title: "测试番剧E [BDRip]",
    })
    .where(eq(anime.id, 5));
});

afterAll(async () => {
  await clearSettingsRows();
  setDandanplayCredentials(null);
  cache.dandanplay = {};
});

describe("getDanmakuContext", () => {
  it("读取 Bangumi 条目、中文/原文标题与年份，清理发布组标签与尾部 bgmid 编号", async () => {
    const context = await getDanmakuContext(1);
    expect(context.laID).toBe(1);
    expect(context.bgmid).toBe(123456);
    expect(context.year).toBe(2024);
    expect(context.episodeStart).toBeNull();
    expect(context.titles[0]).toBe("测试番剧A");
    expect(context.titles).toContain("テストA");
    expect(context.titles).not.toContain("测试番剧A 123456");
    expect(context.titles).toEqual(["测试番剧A", "テストA"]);

    const tagged = await getDanmakuContext(5);
    expect(tagged.titles).toContain("测试番剧E");
    expect(tagged.titles.some((title) => title.includes("[BDRip]"))).toBe(false);
  });

  it("无 bgmid 的番剧返回 bgmID null；不存在或已删除抛错", async () => {
    const noBgm = await getDanmakuContext(8);
    expect(noBgm.bgmid).toBeNull();
    await expect(getDanmakuContext(99999)).rejects.toThrow("番剧不存在");
    await expect(getDanmakuContext(4)).rejects.toThrow("番剧不存在");
  });
});

describe("matchDanmakuPool 开关与保守策略", () => {
  it("总开关关闭：disabled 且不请求上游，各端点一致拒绝", async () => {
    await configureSelfHosted({ enabled: false });

    const result = await matchDanmakuPool(1, "1");
    expect(result).toEqual({
      configured: true,
      enabled: false,
      available: false,
      reason: "disabled",
      bgmID: 123456,
    });
    expect(mocks.match).not.toHaveBeenCalled();
    expect(mocks.search).not.toHaveBeenCalled();

    const pools = await listDanmakuPoolCandidates(1);
    expect(pools).toEqual({
      configured: true,
      enabled: false,
      bgmID: 123456,
      suggestedAnimeId: null,
      matchedAnimeId: null,
      pools: [],
    });
    expect(mocks.search).not.toHaveBeenCalled();

    await expect(listDanmakuPoolEpisodes(1, "20")).rejects.toBeInstanceOf(
      DanmakuDisabledError,
    );
    await expect(
      getDanmakuComments(1, "20", "2001", "token-placeholder"),
    ).rejects.toBeInstanceOf(DanmakuDisabledError);
  });

  it("官方 host 缺凭证：not_configured，不请求上游", async () => {
    await updateDanmakuSettings({
      enabled: true,
      baseUrl: "https://api.dandanplay.net",
      appId: "only-app",
      appSecret: "",
      clearAppSecret: true,
    });

    const result = await matchDanmakuPool(1, "1");
    expect(result).toEqual({
      configured: false,
      enabled: true,
      available: false,
      reason: "not_configured",
      bgmID: 123456,
    });
    expect(mocks.match).not.toHaveBeenCalled();
    expect(mocks.search).not.toHaveBeenCalled();

    const pools = await listDanmakuPoolCandidates(1);
    expect(pools).toEqual({
      configured: false,
      enabled: true,
      bgmID: 123456,
      suggestedAnimeId: null,
      matchedAnimeId: null,
      pools: [],
    });
    await expect(listDanmakuPoolEpisodes(1, "20")).rejects.toBeInstanceOf(
      DanmakuNotConfiguredError,
    );
    await expect(
      getDanmakuComments(1, "20", "2001", "token-placeholder"),
    ).rejects.toBeInstanceOf(DanmakuNotConfiguredError);
  });

  it("bgmid == null 严格返回 no_bangumi，候选与剧集为空且绝不请求上游", async () => {
    await configureSelfHosted();

    const result = await matchDanmakuPool(8, "1");
    expect(result).toEqual({
      configured: true,
      enabled: true,
      available: false,
      reason: "no_bangumi",
      bgmID: null,
    });
    expect(mocks.match).not.toHaveBeenCalled();
    expect(mocks.search).not.toHaveBeenCalled();
    expect(mocks.bangumi).not.toHaveBeenCalled();

    const pools = await listDanmakuPoolCandidates(8);
    expect(pools).toEqual({
      configured: true,
      enabled: true,
      bgmID: null,
      suggestedAnimeId: null,
      matchedAnimeId: null,
      pools: [],
    });

    const episodes = await listDanmakuPoolEpisodes(8, "20", "1");
    expect(episodes).toEqual({
      animeId: "20",
      animeTitle: "",
      matchedEpisodeId: null,
      episodes: [],
    });
    expect(mocks.bangumi).not.toHaveBeenCalled();
  });
});

describe("matchDanmakuPool 策略 A（文件名匹配）", () => {
  it("命中 /match 后直接返回弹幕池与无状态 token，并写 6h 映射缓存", async () => {
    await configureSelfHosted();
    mockStrategyASuccess();

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "20",
      animeTitle: "测试番剧A",
      episodeId: "2001",
      episodeNumber: "1",
      episodeTitle: "第1话 开始",
    });
    expect(mocks.match).toHaveBeenCalledTimes(1);
    expect(mocks.match).toHaveBeenCalledWith("测试番剧A (2024) S01E01.mkv");
    expect(mocks.search).not.toHaveBeenCalled();

    const payload = verifyEpisodeToken(result.pool!.token);
    expect(payload).toMatchObject({
      v: 1,
      lid: 1,
      aid: "20",
      eid: "2001",
      ep: "1",
      es: null,
    });
    expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));

    const entry = cacheEntry("map:1:1:0");
    expect(entry).toBeTruthy();
    expect(entry!.expirationTime!.getTime() - Date.now()).toBeGreaterThan(
      5.5 * HOUR,
    );

    const cached = await matchDanmakuPool(1, "1");
    expect(cached.available).toBe(true);
    expect(cached.pool?.episodeId).toBe("2001");
    expect(mocks.match).toHaveBeenCalledTimes(1);
  });

  it("episode_start 偏移且有显式季号时用 denormalize 后季内集号与解析季号构造文件名", async () => {
    await db
      .update(anime)
      .set({
        name: "测试番剧A 第2季",
        title: "测试番剧A 第2季",
        episode_start: 13,
      })
      .where(eq(anime.id, 5));
    await configureSelfHosted();
    mockStrategyASuccess("第1话 开始");

    const result = await matchDanmakuPool(5, "13");
    expect(result.available).toBe(true);
    expect(mocks.match).toHaveBeenCalledWith("测试番剧A (2024) S02E01.mkv");
    expect(result.pool).toMatchObject({
      animeId: "20",
      episodeId: "2001",
      episodeNumber: "1",
    });
    const payload = verifyEpisodeToken(result.pool!.token);
    expect(payload).toMatchObject({ lid: 5, ep: "13", es: 13 });
  });

  it("episode_start 偏移较大时，季内集号 >= episode_start 不会被二次换算误判", async () => {
    await db
      .update(anime)
      .set({
        name: "测试番剧A 第2季",
        title: "测试番剧A 第2季",
        episode_start: 13,
      })
      .where(eq(anime.id, 5));
    await configureSelfHosted();
    mockStrategyASuccess("第13话 后半");

    const result = await matchDanmakuPool(5, "25");
    expect(result.available).toBe(true);
    expect(mocks.match).toHaveBeenCalledWith("测试番剧A (2024) S02E13.mkv");
    expect(result.pool).toMatchObject({
      animeId: "20",
      episodeId: "2001",
      episodeNumber: "13",
    });
    expect(verifyEpisodeToken(result.pool!.token)).toMatchObject({
      lid: 5,
      ep: "25",
      es: 13,
    });
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("中文季号「第三季」+ episode_start=49 时文件名用 S03E08，56→8 直接命中正片", async () => {
    await db
      .update(anime)
      .set({
        name: "测试番剧A 第三季",
        title: "测试番剧A 第三季",
        episode_start: 49,
      })
      .where(eq(anime.id, 5));
    await configureSelfHosted();
    mockStrategyASuccess("第8话 麻と民間信仰");

    const result = await matchDanmakuPool(5, "56");
    expect(result.available).toBe(true);
    expect(mocks.match).toHaveBeenCalledTimes(1);
    expect(mocks.match).toHaveBeenCalledWith("测试番剧A (2024) S03E08.mkv");
    expect(result.pool).toMatchObject({
      animeId: "20",
      episodeId: "2001",
      episodeNumber: "8",
    });
    expect(verifyEpisodeToken(result.pool!.token)).toMatchObject({
      lid: 5,
      ep: "56",
      es: 49,
    });
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("无显式季号且 episode_start > 1 时跳过策略 A，交给策略 B 不带 season 搜索", async () => {
    await db
      .update(anime)
      .set({ episode_start: 49 })
      .where(eq(anime.id, 5));
    await configureSelfHosted();
    mocks.search.mockResolvedValue([candidate()]);
    mocks.bangumi.mockResolvedValue(
      detail({
        episodes: Array.from({ length: 12 }, (_, index) => ({
          episodeId: `20${String(index + 1).padStart(2, "0")}`,
          episodeNumber: String(index + 1),
          episodeTitle: `第${index + 1}话`,
        })),
      }),
    );

    const result = await matchDanmakuPool(5, "56");
    expect(result.available).toBe(true);
    expect(mocks.match).not.toHaveBeenCalled();
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", { episode: 8 });
    expect(result.pool).toMatchObject({
      animeId: "20",
      episodeId: "2008",
      episodeNumber: "8",
      episodeTitle: "第8话",
    });
    expect(verifyEpisodeToken(result.pool!.token)).toMatchObject({
      lid: 5,
      ep: "56",
      es: 49,
    });
  });

  it("标题带季号时文件名使用解析出的季号；最多尝试 2 个标题候选", async () => {
    await db
      .update(anime)
      .set({ name: "测试番剧A 第2季", title: "测试番剧A 第2季" })
      .where(eq(anime.id, 5));
    await configureSelfHosted();
    mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
    mocks.search.mockRejectedValue(new DanmakuUpstreamError("boom"));

    const result = await matchDanmakuPool(5, "1");
    expect(result.available).toBe(false);
    expect(mocks.match).toHaveBeenCalledTimes(2);
    const fileNames = mocks.match.mock.calls.map((call) => call[0]);
    expect(fileNames[0]).toBe("测试番剧A (2024) S02E01.mkv");
    expect(fileNames[1]).toBe("テストA (2024) S02E01.mkv");
    expect(fileNames.some((name: string) => name.includes("E BDRip"))).toBe(false);
  });

  it("/match 返回的集号与目标不一致时回退策略 B，未知季号不传 season", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "2099",
          animeId: "29",
          animeTitle: "测试番剧A (2024)【动漫】from bahamut",
          episodeTitle: "第2话 错集",
        },
      ],
    });
    mocks.search.mockResolvedValue([candidate()]);
    mocks.bangumi.mockResolvedValue(detail());

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({ animeId: "20", episodeId: "2001" });
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", { episode: 1 });
    expect(mocks.bangumi).toHaveBeenCalledWith("20");
  });

  it("策略 A 同时命中多个渠道时按动漫平台加权选 bilibili 而非 migu", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "3001",
          animeId: "30",
          animeTitle: "测试番剧A (2024)【动漫】from migu",
          episodeTitle: "第1话 咪咕",
        },
        {
          episodeId: "2001",
          animeId: "20",
          animeTitle: "测试番剧A (2024)【动漫】from bilibili",
          episodeTitle: "第1话 B站",
        },
      ],
    });

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "20",
      source: "bilibili",
      episodeId: "2001",
    });
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("策略 A 只命中 migu 时继续搜索策略 B 并优先动漫平台", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "3001",
          animeId: "30",
          animeTitle: "测试番剧A (2024)【动漫】from migu",
          episodeTitle: "第1话 咪咕",
        },
      ],
    });
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "30",
        animeTitle: "测试番剧A (2024)【动漫】from migu",
      }),
      candidate({
        animeId: "20",
        animeTitle: "测试番剧A (2024)【动漫】from bilibili",
      }),
    ]);
    mocks.bangumi.mockResolvedValue(
      detail({
        animeId: "20",
        animeTitle: "测试番剧A (2024)【动漫】from bilibili",
      }),
    );

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "20",
      source: "bilibili",
      episodeId: "2001",
    });
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", { episode: 1 });
  });

  it("默认白名单下策略 A 仅命中 migu 会被跳过，策略 B 失败返回上游错误而不回退 migu", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "3001",
          animeId: "30",
          animeTitle: "测试番剧A (2024)【动漫】from migu",
          episodeTitle: "第1话 咪咕",
        },
      ],
    });
    mocks.search.mockRejectedValue(new DanmakuUpstreamError("搜索超时"));

    const result = await matchDanmakuPool(1, "1");
    expect(result).toMatchObject({
      available: false,
      reason: "upstream_error",
      errorMessage: "搜索超时",
    });
    expect(mocks.search).toHaveBeenCalled();
  });

  it("策略 A 命中 360 / migu 等未允许渠道时跳过并回退策略 B 选核心源", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "3001",
          animeId: "30",
          animeTitle: "测试番剧A (2024)【动漫】from migu",
          episodeTitle: "第1话 咪咕",
        },
        {
          episodeId: "3101",
          animeId: "31",
          animeTitle: "测试番剧A (2024)【动漫】from 360",
          episodeTitle: "第1话 360",
        },
      ],
    });
    mocks.search.mockResolvedValue([candidate()]);
    mocks.bangumi.mockResolvedValue(detail());

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "20",
      source: "bahamut",
      episodeId: "2001",
    });
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", { episode: 1 });
  });

  it("策略 A 仅命中未允许渠道且策略 B 无匹配时返回 not_matched", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "3101",
          animeId: "31",
          animeTitle: "测试番剧A (2024)【动漫】from 360",
          episodeTitle: "第1话 360",
        },
      ],
    });
    mocks.search.mockResolvedValue([]);

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(false);
    expect(result.reason).toBe("not_matched");
    expect(mocks.search).toHaveBeenCalled();
  });

  it("显式 allowedSources 为空数组时全部渠道允许，策略 A migu 命中可用", async () => {
    await configureSelfHosted({ allowedSources: [] });
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "3001",
          animeId: "30",
          animeTitle: "测试番剧A (2024)【动漫】from migu",
          episodeTitle: "第1话 咪咕",
        },
      ],
    });
    mocks.search.mockResolvedValue([]);
    mocks.bangumi.mockResolvedValue(
      detail({ animeId: "30", animeTitle: "测试番剧A (2024)【动漫】from migu" }),
    );

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "30",
      source: "migu",
      episodeId: "3001",
    });
  });

  it("合集区间标题（第1-3话）按范围内兼容", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({
      isMatched: true,
      matches: [
        {
          episodeId: "2002",
          animeId: "20",
          animeTitle: "测试番剧A (2024)【动漫】from bahamut",
          episodeTitle: "第1-3话 合集",
        },
      ],
    });

    const result = await matchDanmakuPool(1, "2");
    expect(result.available).toBe(true);
    expect(result.pool?.episodeId).toBe("2002");
    expect(mocks.search).not.toHaveBeenCalled();
  });
});

describe("matchDanmakuPool 策略 B（搜索 + 打分 + 详情）", () => {
  it("自建模式按标题/年份/集数打分命中候选并三级找集", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
    mocks.search.mockResolvedValue([candidate()]);
    mocks.bangumi.mockResolvedValue(
      detail({
        episodes: [
          { episodeId: "1999", episodeNumber: "9", episodeTitle: "第9话" },
          { episodeId: "2003", episodeNumber: "03", episodeTitle: "第3话 开始" },
        ],
      }),
    );

    const result = await matchDanmakuPool(1, "3");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "20",
      animeTitle: "测试番剧A",
      episodeId: "2003",
      episodeNumber: "03",
      episodeTitle: "第3话 开始",
    });
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", { episode: 3 });
  });

  it("显式季号传 season；带 season 搜到 0 个有效候选时自动降级不带 season 重搜并命中改译名", async () => {
    await db
      .update(anime)
      .set({
        name: "测试番剧A 第三季",
        title: "测试番剧A 第三季",
        episode_start: 49,
      })
      .where(eq(anime.id, 5));
    await configureSelfHosted();
    mocks.search.mockImplementation(
      async (
        _keyword: string,
        options: { season?: number; episode?: number },
      ) => {
        if (options.season != null) return [];
        return [
          candidate({
            animeId: "77",
            animeTitle: "测试番剧A 第三季 (2024)【动画】from dandan",
            startDate: "2024-01-01T00:00:00+08:00",
            episodeCount: 12,
          }),
        ];
      },
    );
    mocks.bangumi.mockResolvedValue(
      detail({
        animeId: "77",
        animeTitle: "测试番剧A 第三季 (2024)【动画】from dandan",
        episodes: Array.from({ length: 12 }, (_, index) => ({
          episodeId: `77${String(index + 1).padStart(2, "0")}`,
          episodeNumber: String(index + 1),
          episodeTitle: `第${index + 1}话`,
        })),
      }),
    );

    const result = await matchDanmakuPool(5, "56");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "77",
      animeTitle: "测试番剧A 第三季",
      source: "dandan",
      episodeId: "7708",
      episodeNumber: "8",
    });
    expect(mocks.match).toHaveBeenCalledWith("测试番剧A (2024) S03E08.mkv");
    expect(mocks.search).toHaveBeenNthCalledWith(1, "测试番剧A", {
      season: 3,
      episode: 8,
    });
    expect(mocks.search).toHaveBeenNthCalledWith(2, "测试番剧A", {
      episode: 8,
    });
    expect(mocks.search).toHaveBeenCalledTimes(2);
  });

  it("策略 B 核心源绝对优先：即使影视站点数更高，也优先 bilibili 而非 tencent", async () => {
    await configureSelfHosted();
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "22",
        animeTitle: "测试番剧A (2024)【动漫】from tencent",
        startDate: "2024-01-01T00:00:00+08:00",
      }),
      candidate({
        animeId: "21",
        animeTitle: "测试番剧A (2023)【动漫】from bilibili",
        startDate: "2023-01-01T00:00:00+08:00",
      }),
    ]);
    mocks.bangumi.mockImplementation(async (animeId: string) => {
      if (animeId === "21") {
        return detail({
          animeId: "21",
          animeTitle: "测试番剧A (2023)【动漫】from bilibili",
        });
      }
      return detail({
        animeId: "22",
        animeTitle: "测试番剧A (2024)【动漫】from tencent",
      });
    });

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "21",
      source: "bilibili",
      episodeId: "2001",
    });
    expect(mocks.bangumi).toHaveBeenCalledWith("21");
  });

  it("策略 B 过滤未允许渠道，不把 360 / migu / imgo 送入候选与详情核验", async () => {
    await configureSelfHosted();
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "30",
        animeTitle: "测试番剧A (2024)【动漫】from migu",
      }),
      candidate({
        animeId: "31",
        animeTitle: "测试番剧A (2024)【动漫】from 360",
      }),
      candidate({
        animeId: "32",
        animeTitle: "测试番剧A (2024)【动漫】from imgo",
      }),
    ]);

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(false);
    expect(result.reason).toBe("not_matched");
    expect(mocks.bangumi).not.toHaveBeenCalled();
  });

  it("官方模式无 source 候选不受 allowedSources 白名单影响", async () => {
    await configureOfficial();
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "30",
        animeTitle: "测试番剧A (2024)【动漫】",
      }),
    ]);
    mocks.bangumi.mockResolvedValue(
      detail({ animeId: "30", animeTitle: "测试番剧A (2024)【动漫】" }),
    );

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "30",
      source: null,
      episodeId: "2001",
    });
  });

  it("官方模式对 Top 3 候选拉详情核对 subjectIdOf(detail) === bgmid 并给予最高加权", async () => {
    await configureOfficial();
    mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "30",
        animeTitle: "测试番剧A (2024)【动漫】from bilibili",
      }),
      candidate({
        animeId: "31",
        animeTitle: "测试番剧A (2023)【动漫】from bahamut",
        startDate: "2023-01-01T00:00:00+08:00",
      }),
    ]);
    mocks.bangumi.mockImplementation(async (animeId: string) => {
      if (animeId === "30") {
        return detail({
          animeId: "30",
          bangumiUrl: "https://bgm.tv/subject/999999",
          episodes: [
            { episodeId: "3001", episodeNumber: "1", episodeTitle: "第1话" },
          ],
        });
      }
      if (animeId === "31") {
        // 验证 onlineDatabases 回退解析
        return detail({
          animeId: "31",
          animeTitle: "测试番剧A (2023)【动漫】from bahamut",
          bangumiUrl: null,
          onlineDatabases: [
            { name: "Bangumi", url: "https://bangumi.tv/subject/123456" },
          ],
          episodes: [
            { episodeId: "3101", episodeNumber: "1", episodeTitle: "第1话" },
          ],
        });
      }
      return null;
    });

    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(true);
    expect(result.pool).toMatchObject({
      animeId: "31",
      episodeId: "3101",
      animeTitle: "测试番剧A",
    });
    // 官方模式搜索不附加自建 season/episode 过滤参数
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", {});
    expect(mocks.bangumi).toHaveBeenCalledWith("30");
    expect(mocks.bangumi).toHaveBeenCalledWith("31");
  });

  it("三级找集：episodeNumber（含前导零）→ episodeTitle 提取 → 顺序下标兜底", () => {
    const episodes: DdpEpisode[] = [
      { episodeId: "1", episodeNumber: "03", episodeTitle: "第3话" },
      { episodeId: "2", episodeNumber: "", episodeTitle: "第5话 标题提取" },
      { episodeId: "3", episodeNumber: "88", episodeTitle: "无数字标题" },
      { episodeId: "4", episodeNumber: "99", episodeTitle: "第7话 标题提取" },
    ];
    expect(findEpisodeInDetail(episodes, "3", null)?.episodeId).toBe("1");
    expect(findEpisodeInDetail(episodes, "03", null)?.episodeId).toBe("1");
    expect(findEpisodeInDetail(episodes, "5", null)?.episodeId).toBe("2");
    expect(findEpisodeInDetail(episodes, "7", null)?.episodeId).toBe("4");
    expect(findEpisodeInDetail(episodes, "6", null)).toBeNull();

    // episode_start 换算：绝对 13 → 季内 1
    const shifted: DdpEpisode[] = [
      { episodeId: "a", episodeNumber: "1", episodeTitle: "第1话" },
      { episodeId: "b", episodeNumber: "2", episodeTitle: "第2话" },
    ];
    expect(findEpisodeInDetail(shifted, "13", 13)?.episodeId).toBe("a");

    // 全部为空 → 按季内集号下标
    const allEmpty: DdpEpisode[] = [
      { episodeId: "x", episodeNumber: "", episodeTitle: "" },
      { episodeId: "y", episodeNumber: "", episodeTitle: "" },
    ];
    expect(findEpisodeInDetail(allEmpty, "2", null)?.episodeId).toBe("y");
    expect(findEpisodeInDetail(allEmpty, "3", null)).toBeNull();

    // 全为顺序数字 → 按下标
    const sequential: DdpEpisode[] = [
      { episodeId: "s1", episodeNumber: "1", episodeTitle: "" },
      { episodeId: "s2", episodeNumber: "2", episodeTitle: "" },
    ];
    expect(findEpisodeInDetail(sequential, "2", null)?.episodeId).toBe("s2");

    // 非顺序且无匹配 → 不兜底
    const nonSequential: DdpEpisode[] = [
      { episodeId: "n1", episodeNumber: "1", episodeTitle: "" },
      { episodeId: "n3", episodeNumber: "3", episodeTitle: "" },
    ];
    expect(findEpisodeInDetail(nonSequential, "2", null)).toBeNull();
    expect(findEpisodeInDetail(nonSequential, "2.5", null)).toBeNull();
    expect(findEpisodeInDetail([], "1", null)).toBeNull();
  });

  it("真实弹弹play 19444 结构：绝对 56 / episode_start=49 命中正片第8话 194440008，不被 S8 Episode 56 误抢", () => {
    const regularTitles = [
      "第1话 蝗",
      "第2话 火鼠の皮衣",
      "第3话 麺麭[パン]がなければ",
      "第4话 最後の一冊",
      "第5话 白蛇仙女",
      "第6话 紙の村",
      "第7话 賭け",
      "第8话 麻と民間信仰",
      "第9话 積み重なる問題",
      "第10话 西都",
      "第11话",
      "第12话",
    ];
    const dandanEpisodes: DdpEpisode[] = [
      ...regularTitles.map((episodeTitle, index) => ({
        episodeId: `19444${String(index + 1).padStart(4, "0")}`,
        episodeNumber: String(index + 1),
        episodeTitle,
      })),
      ...Array.from({ length: 8 }, (_, index) => {
        const number = index + 1;
        return {
          episodeId: `19444${String(9000 + number)}`,
          episodeNumber: `S${number}`,
          episodeTitle: `S${number} Maomao no Hitorigoto Episode ${48 + number}`,
        };
      }),
    ];

    expect(findEpisodeInDetail(dandanEpisodes, "56", 49)).toMatchObject({
      episodeId: "194440008",
      episodeNumber: "8",
      episodeTitle: "第8话 麻と民間信仰",
    });
    expect(findEpisodeInDetail(dandanEpisodes, "8", null)?.episodeId).toBe(
      "194440008",
    );

    // 即使特别篇排在前面，标题含 Episode 56 的 S8 也不能抢在正片第8话之前
    const specialFirst = [
      ...dandanEpisodes.filter((item) => item.episodeNumber.startsWith("S")),
      ...dandanEpisodes.filter((item) => !item.episodeNumber.startsWith("S")),
    ];
    expect(findEpisodeInDetail(specialFirst, "56", 49)?.episodeId).toBe(
      "194440008",
    );
  });

  it("策略 B 服务链路支持 episodeTitle 提取集号与顺序下标兜底", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
    mocks.search.mockResolvedValue([candidate()]);

    // episodeTitle 提取 "第2话"
    mocks.bangumi.mockResolvedValue(
      detail({
        episodes: [
          { episodeId: "7001", episodeNumber: "", episodeTitle: "第2话 提取" },
        ],
      }),
    );
    let result = await matchDanmakuPool(1, "2");
    expect(result.pool?.episodeId).toBe("7001");

    // 清掉 map 缓存，测试全部为空时顺序下标
    cache.dandanplay = {};
    mocks.bangumi.mockResolvedValue(
      detail({
        episodes: [
          { episodeId: "8001", episodeNumber: "", episodeTitle: "" },
          { episodeId: "8002", episodeNumber: "", episodeTitle: "" },
        ],
      }),
    );
    result = await matchDanmakuPool(1, "2");
    expect(result.pool?.episodeId).toBe("8002");
  });

  it("上游错误 / 限流降级为 available:false 且不写负缓存", async () => {
    await configureSelfHosted();
    mocks.match.mockRejectedValue(new DanmakuUpstreamError("连接超时"));
    mocks.search.mockRejectedValue(new DanmakuUpstreamError("连接超时"));

    const failed = await matchDanmakuPool(1, "1");
    expect(failed.available).toBe(false);
    expect(failed.reason).toBe("upstream_error");
    expect(failed.errorMessage).toContain("连接超时");
    expect(cacheEntry("map:1:1:0")).toBeUndefined();

    await matchDanmakuPool(1, "1");
    expect(mocks.match).toHaveBeenCalledTimes(2);

    mocks.match.mockReset();
    mocks.match.mockRejectedValue(new DanmakuRateLimitError());
    const limited = await matchDanmakuPool(1, "1");
    expect(limited.available).toBe(false);
    expect(limited.reason).toBe("rate_limited");
    expect(limited.errorMessage).toContain("频繁");
    expect(cacheEntry("map:1:1:0")).toBeUndefined();
  });

  it("未命中写 1h 负缓存（not_matched），新番补录前不重复请求上游", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "50",
        animeTitle: "完全无关的故事 (1990)【动漫】from dandan",
        startDate: "1990-01-01",
        episodeCount: 2,
      }),
    ]);
    mocks.bangumi.mockResolvedValue(null);

    const first = await matchDanmakuPool(1, "1");
    expect(first.available).toBe(false);
    expect(first.reason).toBe("not_matched");
    const entry = cacheEntry("map:1:1:0");
    expect(entry).toBeTruthy();
    const remaining = entry!.expirationTime!.getTime() - Date.now();
    expect(remaining).toBeGreaterThan(0.9 * HOUR);
    expect(remaining).toBeLessThanOrEqual(1.1 * HOUR);

    const matchCalls = mocks.match.mock.calls.length;
    const searchCalls = mocks.search.mock.calls.length;
    const second = await matchDanmakuPool(1, "1");
    expect(second.available).toBe(false);
    expect(second.reason).toBe("not_matched");
    expect(mocks.match.mock.calls.length).toBe(matchCalls);
    expect(mocks.search.mock.calls.length).toBe(searchCalls);
  });

  it("候选命中但详情缺少该集时返回 episode_not_found 并写 1h 负缓存", async () => {
    await configureSelfHosted();
    mocks.match.mockResolvedValue({ isMatched: false, matches: [] });
    mocks.search.mockResolvedValue([candidate()]);
    mocks.bangumi.mockResolvedValue(
      detail({
        episodes: [
          { episodeId: "2001", episodeNumber: "1", episodeTitle: "第1话" },
        ],
      }),
    );

    const first = await matchDanmakuPool(1, "5");
    expect(first.available).toBe(false);
    expect(first.reason).toBe("episode_not_found");
    const entry = cacheEntry("map:1:5:0");
    expect(entry).toBeTruthy();
    expect(entry!.expirationTime!.getTime() - Date.now()).toBeLessThanOrEqual(
      1.1 * HOUR,
    );

    const matchCalls = mocks.match.mock.calls.length;
    const searchCalls = mocks.search.mock.calls.length;
    const second = await matchDanmakuPool(1, "5");
    expect(second.reason).toBe("episode_not_found");
    expect(mocks.match.mock.calls.length).toBe(matchCalls);
    expect(mocks.search.mock.calls.length).toBe(searchCalls);
  });
});

describe("listDanmakuPoolCandidates 换源候选", () => {
  it("自建模式不拉详情：干净标题、来源/年份/集数、推荐与已匹配标记、排序", async () => {
    await configureSelfHosted();
    mocks.search.mockResolvedValue([
      candidate({ animeId: "21", animeTitle: "测试番剧A (2024)【动漫】from bahamut" }),
      candidate({ animeId: "20", animeTitle: "测试番剧A (2024)【动漫】from bilibili" }),
      candidate({ animeId: "22", animeTitle: "测试番剧A (2024)【动漫】from dandan" }),
    ]);

    const result = await listDanmakuPoolCandidates(1);
    expect(result.configured).toBe(true);
    expect(result.enabled).toBe(true);
    expect(result.bgmID).toBe(123456);
    // 动漫原生平台加权后 bilibili(12) > bahamut(10) > dandan(9)
    expect(result.suggestedAnimeId).toBe("20");
    expect(result.matchedAnimeId).toBe("20");
    expect(mocks.search).toHaveBeenCalledTimes(1);
    expect(mocks.search).toHaveBeenCalledWith("测试番剧A", {});
    expect(mocks.bangumi).not.toHaveBeenCalled();

    expect(result.pools).toHaveLength(3);
    expect(result.pools[0]).toMatchObject({
      animeId: "20",
      animeTitle: "测试番剧A (2024)【动漫】from bilibili",
      title: "测试番剧A",
      year: 2024,
      source: "bilibili",
      typeDescription: "动漫",
      episodeCount: 12,
      matched: true,
    });
    expect(result.pools.filter((pool) => pool.matched)).toHaveLength(1);
    expect(result.pools.map((pool) => pool.source)).toEqual(
      expect.arrayContaining(["bahamut", "bilibili", "dandan"]),
    );
  });

  it("传入关键词时仅搜索一次并回显 keyword；低置信候选不标记已匹配", async () => {
    await configureSelfHosted();
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "60",
        animeTitle: "手动番剧 (2020)【动漫】from bahamut",
        startDate: "2020-01-01",
        episodeCount: 12,
      }),
    ]);

    const result = await listDanmakuPoolCandidates(1, "  手动关键词  ");
    expect(mocks.search).toHaveBeenCalledTimes(1);
    expect(mocks.search).toHaveBeenCalledWith("手动关键词", {});
    expect(result.keyword).toBe("手动关键词");
    expect(result.suggestedAnimeId).toBe("60");
    expect(result.matchedAnimeId).toBeNull();
    expect(result.pools[0]).toMatchObject({
      animeId: "60",
      title: "手动番剧",
      source: "bahamut",
      year: 2020,
      matched: false,
    });
  });

  it("官方模式对 Top 3 拉详情核对 bgmSubjectId，并置顶 matched 候选", async () => {
    await configureOfficial();
    mocks.search.mockResolvedValue([
      candidate({ animeId: "30", animeTitle: "测试番剧A (2024)【动漫】from bilibili" }),
      candidate({ animeId: "31", animeTitle: "测试番剧A (2023)【动漫】from bahamut", startDate: "2023-01-01" }),
      candidate({ animeId: "32", animeTitle: "测试番剧A (2022)【动漫】from dandan", startDate: "2022-01-01" }),
    ]);
    mocks.bangumi.mockImplementation(async (animeId: string) => {
      if (animeId === "30") {
        return detail({
          animeId: "30",
          bangumiUrl: "https://bgm.tv/subject/999999",
        });
      }
      if (animeId === "31") {
        return detail({
          animeId: "31",
          bangumiUrl: "https://bgm.tv/subject/123456",
        });
      }
      return detail({
        animeId: "32",
        bangumiUrl: null,
        onlineDatabases: null,
      });
    });

    const result = await listDanmakuPoolCandidates(1);
    expect(result.matchedAnimeId).toBe("31");
    expect(result.pools[0]).toMatchObject({
      animeId: "31",
      matched: true,
      bgmSubjectId: 123456,
    });
    expect(result.pools.find((pool) => pool.animeId === "30")?.bgmSubjectId).toBe(
      999999,
    );
    expect(mocks.bangumi).toHaveBeenCalledTimes(3);
  });

  it("自建模式候选池按 allowedSources 过滤未允许渠道，核心源优先置顶", async () => {
    await configureSelfHosted();
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "30",
        animeTitle: "测试番剧A (2024)【动漫】from migu",
      }),
      candidate({
        animeId: "31",
        animeTitle: "测试番剧A (2024)【动漫】from 360",
      }),
      candidate({
        animeId: "32",
        animeTitle: "测试番剧A (2024)【动漫】from imgo",
      }),
      candidate({
        animeId: "22",
        animeTitle: "测试番剧A (2024)【动漫】from tencent",
      }),
      candidate({
        animeId: "21",
        animeTitle: "测试番剧A (2023)【动漫】from bilibili",
        startDate: "2023-01-01T00:00:00+08:00",
      }),
    ]);

    const result = await listDanmakuPoolCandidates(1);
    expect(result.pools.map((pool) => pool.source)).toEqual([
      "bilibili",
      "tencent",
    ]);
    expect(result.pools[0]).toMatchObject({
      animeId: "21",
      source: "bilibili",
      matched: true,
    });
    expect(result.matchedAnimeId).toBe("21");
    expect(result.suggestedAnimeId).toBe("21");
  });

  it("自建模式 allowedSources 显式为空数组时全部渠道可出现在候选池", async () => {
    await configureSelfHosted({ allowedSources: [] });
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "30",
        animeTitle: "测试番剧A (2024)【动漫】from migu",
      }),
      candidate({
        animeId: "31",
        animeTitle: "测试番剧A (2024)【动漫】from 360",
      }),
    ]);

    const result = await listDanmakuPoolCandidates(1);
    expect(result.pools.map((pool) => pool.source).sort()).toEqual([
      "360",
      "migu",
    ]);
  });

  it("官方模式候选没有 source 时不受白名单过滤", async () => {
    await configureOfficial();
    mocks.search.mockResolvedValue([
      candidate({
        animeId: "40",
        animeTitle: "测试番剧A (2024)【动漫】",
      }),
    ]);
    mocks.bangumi.mockResolvedValue(
      detail({ animeId: "40", animeTitle: "测试番剧A (2024)【动漫】" }),
    );

    const result = await listDanmakuPoolCandidates(1);
    expect(result.pools).toHaveLength(1);
    expect(result.pools[0].source).toBeNull();
  });

  it("上游搜索失败（限流/普通错误）抛出可读错误", async () => {
    await configureSelfHosted();
    mocks.search.mockRejectedValue(new DanmakuRateLimitError());
    await expect(listDanmakuPoolCandidates(1)).rejects.toThrow(
      "弹幕库搜索失败：弹幕源请求过于频繁，请稍后再试",
    );

    cache.dandanplay = {};
    mocks.search.mockReset();
    mocks.search.mockRejectedValue(new DanmakuUpstreamError("boom"));
    await expect(listDanmakuPoolCandidates(1)).rejects.toThrow(
      "弹幕库搜索失败",
    );
  });
});

describe("listDanmakuPoolEpisodes 懒加载剧集", () => {
  it("按候选 animeId 拉详情并为每集签发 token；按当前集号找 matchedEpisodeId", async () => {
    await configureSelfHosted();
    mocks.bangumi.mockResolvedValue(
      detail({
        animeTitle: "测试番剧A (2024)【动漫】from bahamut",
        episodes: [
          { episodeId: "2001", episodeNumber: "1", episodeTitle: "第1话" },
          { episodeId: "2002", episodeNumber: "02", episodeTitle: "第2话" },
          { episodeId: "bad", episodeNumber: "3", episodeTitle: "非法 ID 被过滤" },
        ],
      }),
    );

    const result = await listDanmakuPoolEpisodes(1, "20", "2");
    expect(result.animeId).toBe("20");
    expect(result.animeTitle).toBe("测试番剧A");
    expect(result.matchedEpisodeId).toBe("2002");
    expect(result.episodes).toHaveLength(2);
    expect(result.episodes[0]).toMatchObject({
      episodeId: "2001",
      episodeNumber: "1",
      episodeTitle: "第1话",
    });
    expect(
      verifyEpisodeToken(result.episodes[0].token),
    ).toMatchObject({
      lid: 1,
      aid: "20",
      eid: "2001",
      ep: "2",
      es: null,
    });
    expect(
      verifyEpisodeToken(result.episodes[1].token),
    ).toMatchObject({ eid: "2002", ep: "2" });

    // 不传当前集号：不找 matchedEpisodeId，token.ep 用各集自身集号
    const withoutEpisode = await listDanmakuPoolEpisodes(1, "20");
    expect(withoutEpisode.matchedEpisodeId).toBeNull();
    expect(verifyEpisodeToken(withoutEpisode.episodes[0].token).ep).toBe("1");
    expect(verifyEpisodeToken(withoutEpisode.episodes[1].token).ep).toBe("02");
    // 详情缓存命中，只请求一次上游
    expect(mocks.bangumi).toHaveBeenCalledTimes(1);
  });

  it("详情 404 或编号非法给出可读错误", async () => {
    await configureSelfHosted();
    mocks.bangumi.mockResolvedValue(null);
    await expect(listDanmakuPoolEpisodes(1, "20")).rejects.toThrow(
      "弹幕池不存在或已失效，请重新搜索",
    );
    await expect(listDanmakuPoolEpisodes(1, "abc")).rejects.toThrow(
      "弹幕池编号不合法",
    );
  });
});

describe("getDanmakuComments 评论与无状态 token", () => {
  it("校验 token 归属并返回按时间排序的转换结果，命中缓存不重复请求", async () => {
    await configureSelfHosted();
    const token = await obtainToken();
    mocks.comments.mockResolvedValue([
      { p: "3,1,16777215,0", m: "弹幕B" },
      { p: "1,5,255,0", m: "弹幕A" },
      { p: "2,4,0,0", m: "弹幕C" },
      { p: "bad", m: "坏条目" },
    ]);

    const result = await getDanmakuComments(1, "20", "2001", token);
    expect(result.episodeId).toBe("2001");
    expect(result.count).toBe(3);
    expect(result.comments).toEqual([
      { time: 1, mode: 1, color: "#0000ff", text: "弹幕A" },
      { time: 2, mode: 2, color: "#000000", text: "弹幕C" },
      { time: 3, mode: 0, color: "#ffffff", text: "弹幕B" },
    ]);
    expect(mocks.comments).toHaveBeenCalledTimes(1);
    expect(mocks.comments).toHaveBeenCalledWith("2001", 0);

    const entry = cacheEntry("comment:2001:0:self_hosted");
    expect(entry).toBeTruthy();
    const ttl = entry!.expirationTime!.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(29 * MINUTE);
    expect(ttl).toBeLessThanOrEqual(31 * MINUTE);

    const cached = await getDanmakuComments(1, "20", "2001", token);
    expect(cached).toEqual(result);
    expect(mocks.comments).toHaveBeenCalledTimes(1);
  });

  it("缓存 TTL 使用 cacheTtlMinutes，key 含 episodeId + chConvert + upstreamMode", async () => {
    await configureSelfHosted({ cacheTtlMinutes: 5, chConvert: 1 });
    const token = await obtainToken();
    mocks.comments.mockResolvedValue([{ p: "1,1,16777215,0", m: "A" }]);

    await getDanmakuComments(1, "20", "2001", token);
    expect(mocks.comments).toHaveBeenCalledWith("2001", 1);
    const entry = cacheEntry("comment:2001:1:self_hosted");
    expect(entry).toBeTruthy();
    const ttl = entry!.expirationTime!.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(4.5 * MINUTE);
    expect(ttl).toBeLessThanOrEqual(5.5 * MINUTE);
  });

  it("官方模式下 comment 缓存 key 含 official 且透传 chConvert", async () => {
    await configureOfficial();
    const token = await obtainToken();
    mocks.comments.mockResolvedValue([{ p: "1,1,16777215,0", m: "官方弹幕" }]);

    const result = await getDanmakuComments(1, "20", "2001", token);
    expect(result.comments[0].text).toBe("官方弹幕");
    expect(mocks.comments).toHaveBeenCalledWith("2001", 0);
    expect(cacheEntry("comment:2001:0:official")).toBeTruthy();
  });

  it("token 被篡改、格式非法、跨番剧、跨剧集、过期均被拒绝", async () => {
    await configureSelfHosted();
    const token = await obtainToken();

    const tampered = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
    await expect(getDanmakuComments(1, "20", "2001", tampered)).rejects.toThrow(
      "弹幕凭证无效",
    );
    await expect(getDanmakuComments(1, "20", "2001", "bad")).rejects.toThrow(
      "弹幕凭证无效",
    );
    await expect(
      getDanmakuComments(1, "21", "2001", token),
    ).rejects.toThrow("弹幕凭证与当前番剧不匹配");
    await expect(
      getDanmakuComments(1, "20", "2002", token),
    ).rejects.toThrow("弹幕凭证与当前剧集不匹配");
    await expect(getDanmakuComments(1, "abc", "2001", token)).rejects.toThrow(
      "弹幕节目编号不合法",
    );

    const realNow = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(realNow);
    try {
      const fresh = issueEpisodeToken({
        laID: 1,
        animeId: "20",
        episodeId: "2001",
        episode: "1",
        episodeStart: null,
      });
      nowSpy.mockReturnValue(realNow + 25 * HOUR);
      expect(() => verifyEpisodeToken(fresh)).toThrow("弹幕凭证已过期");
    } finally {
      nowSpy.mockRestore();
    }
    expect(mocks.comments).not.toHaveBeenCalled();
  });

  it("上游 404（danmu_api 重启漂移）清 map/detail/comment 缓存并抛过期错误，便于重匹配", async () => {
    await configureSelfHosted();
    const token = await obtainToken();
    mocks.bangumi.mockResolvedValue(detail());
    await listDanmakuPoolEpisodes(1, "20");
    expect(cacheEntry("map:1:1:0")).toBeTruthy();
    expect(cacheEntry("detail:20")).toBeTruthy();

    mocks.comments.mockRejectedValue(new DanmakuEpisodeGoneError());
    await expect(
      getDanmakuComments(1, "20", "2001", token),
    ).rejects.toBeInstanceOf(DanmakuEpisodeGoneError);
    expect(cacheEntry("map:1:1:0")).toBeUndefined();
    expect(cacheEntry("detail:20")).toBeUndefined();
    expect(cacheEntry("comment:2001:0:self_hosted")).toBeUndefined();

    // 重新匹配会再次请求上游（map 缓存已被清除）
    mockStrategyASuccess();
    const rematched = await matchDanmakuPool(1, "1");
    expect(rematched.available).toBe(true);
    expect(mocks.match).toHaveBeenCalledTimes(2);
  });

  it("其他上游错误不写入弹幕缓存", async () => {
    await configureSelfHosted();
    const token = await obtainToken();
    mocks.comments.mockRejectedValue(new DanmakuUpstreamError("boom"));
    await expect(
      getDanmakuComments(1, "20", "2001", token),
    ).rejects.toBeInstanceOf(DanmakuUpstreamError);
    expect(cacheEntry("comment:2001:0:self_hosted")).toBeUndefined();
  });
});
