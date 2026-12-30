import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

const { mockSearch, mockDetail, mockComments } = vi.hoisted(() => ({
  mockSearch: vi.fn(),
  mockDetail: vi.fn(),
  mockComments: vi.fn(),
}));

vi.mock("../../common/api-clients/dandanplay.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../common/api-clients/dandanplay.js")
    >();
  return {
    ...actual,
    searchDandanplayEpisodes: mockSearch,
    getDandanplayBangumi: mockDetail,
    getDandanplayComments: mockComments,
  };
});

import cache from "../../common/cache.js";
import { db } from "../../common/database/connection.js";
import { anime } from "../../common/database/schema/anime.js";
import { eq } from "drizzle-orm";
import {
  getDanmakuComments,
  getDanmakuContext,
  listDanmakuPools,
  matchDanmakuPool,
} from "../../services/v2/anime/danmaku.js";
import {
  updateDanmakuSettings,
} from "../../services/v2/anime/danmaku-settings.js";
import { DanmakuNotConfiguredError } from "../../common/api-clients/dandanplay.js";

const TEST_HOST = "http://127.0.0.1:8788";

async function setCredentials(appId: string, appSecret: string) {
  await updateDanmakuSettings({ host: TEST_HOST, appId, appSecret });
}

const CANDIDATE = {
  animeId: "500",
  animeTitle: "测试番剧A",
  imageUrl: null,
  episodeCount: 1,
  episodes: [
    { episodeId: "50001", episodeTitle: "第1话", episodeNumber: "1" },
  ],
};

const DETAIL = {
  animeId: "500",
  animeTitle: "测试番剧A",
  imageUrl: "https://example.com/ddp.jpg",
  bangumiUrl: "https://bangumi.tv/subject/123456",
  onlineDatabases: [],
  isOnAir: false,
  episodes: [
    { episodeId: "50001", episodeTitle: "第1话", episodeNumber: "1" },
    { episodeId: "50002", episodeTitle: "第2话", episodeNumber: "2" },
  ],
};

beforeEach(async () => {
  vi.clearAllMocks();
  cache.dandanplay = {};
  await setCredentials("test-app", "test-secret");

  mockSearch.mockResolvedValue([CANDIDATE]);
  mockDetail.mockResolvedValue(DETAIL);
  mockComments.mockResolvedValue([]);
});

afterAll(async () => {
  await db.update(anime).set({ episode_start: null }).where(eq(anime.id, 1));
});

describe("getDanmakuContext", () => {
  it("读取 Bangumi ID、集数偏移与中文优先标题", async () => {
    const context = await getDanmakuContext(1);
    expect(context.bgmid).toBe(123456);
    expect(context.episodeStart).toBeNull();
    expect(context.titles[0]).toBe("测试番剧A");
    expect(context.titles).toContain("テストA");
  });

  it("无 bggm 关联的番剧 bgmid 为 null", async () => {
    const context = await getDanmakuContext(8);
    expect(context.bgmid).toBeNull();
  });

  it("番剧不存在时抛错", async () => {
    await expect(getDanmakuContext(99999)).rejects.toThrow("番剧不存在");
  });
});

describe("matchDanmakuPool", () => {
  it("未配置凭证时返回 not_configured", async () => {
    await setCredentials("", "");
    const result = await matchDanmakuPool(1, "1");
    expect(result).toEqual({
      configured: false,
      available: false,
      reason: "not_configured",
    });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("无 Bangumi 关联时返回 no_bangumi", async () => {
    const result = await matchDanmakuPool(8, "1");
    expect(result.configured).toBe(true);
    expect(result.available).toBe(false);
    expect(result.reason).toBe("no_bangumi");
  });

  it("标题搜索 + bangumiUrl 精确比对后返回节目编号", async () => {
    const result = await matchDanmakuPool(1, "1");
    expect(mockSearch).toHaveBeenCalledWith("测试番剧A");
    expect(result.available).toBe(true);
    expect(result.bgmID).toBe(123456);
    expect(result.pool).toMatchObject({
      animeId: "500",
      animeTitle: "测试番剧A",
      episodeId: "50001",
      episodeNumber: "1",
      episodeTitle: "第1话",
    });
    expect(result.pool?.token).toBeTruthy();
  });

  it("bangumiUrl 指向其它条目时判定 not_matched", async () => {
    mockDetail.mockResolvedValue({
      ...DETAIL,
      bangumiUrl: "https://bangumi.tv/subject/999999",
    });
    const result = await matchDanmakuPool(1, "1");
    expect(result.available).toBe(false);
    expect(result.reason).toBe("not_matched");
  });

  it("未命中集数时返回 episode_not_found", async () => {
    const result = await matchDanmakuPool(1, "99");
    expect(result.available).toBe(false);
    expect(result.reason).toBe("episode_not_found");
  });

  it("episode_start 偏移下按季内编号匹配", async () => {
    await db.update(anime).set({ episode_start: 13 }).where(eq(anime.id, 1));
    try {
      const absolute = await matchDanmakuPool(1, "13");
      expect(absolute.pool?.episodeId).toBe("50001");

      cache.dandanplay = {};
      const second = await matchDanmakuPool(1, "14");
      expect(second.pool?.episodeId).toBe("50002");
    } finally {
      await db.update(anime).set({ episode_start: null }).where(eq(anime.id, 1));
    }
  });

  it("命中的映射会被缓存，重复匹配不再请求上游", async () => {
    await matchDanmakuPool(1, "1");
    mockSearch.mockClear();
    mockDetail.mockClear();

    const cached = await matchDanmakuPool(1, "2");
    expect(cached.pool?.episodeId).toBe("50002");
    expect(mockSearch).not.toHaveBeenCalled();
    expect(mockDetail).not.toHaveBeenCalled();
  });

  it("搜索彻底失败返回 upstream_error 且不缓存失败结果", async () => {
    mockSearch.mockRejectedValue(new Error("network down"));
    const failed = await matchDanmakuPool(1, "1");
    expect(failed.available).toBe(false);
    expect(failed.reason).toBe("upstream_error");

    mockSearch.mockResolvedValue([CANDIDATE]);
    const recovered = await matchDanmakuPool(1, "1");
    expect(recovered.available).toBe(true);
  });
});

describe("listDanmakuPools", () => {
  it("返回候选番剧并按匹配优先排序", async () => {
    mockSearch.mockResolvedValue([
      CANDIDATE,
      { ...CANDIDATE, animeId: "501", animeTitle: "无关番剧" },
    ]);
    mockDetail.mockImplementation(async (animeId: string) =>
      animeId === "500"
        ? DETAIL
        : { ...DETAIL, animeId: "501", bangumiUrl: "https://bangumi.tv/subject/999999" }
    );

    const result = await listDanmakuPools(1);
    expect(result.configured).toBe(true);
    expect(result.matchedAnimeId).toBe("500");
    expect(result.pools).toHaveLength(2);
    expect(result.pools[0].matched).toBe(true);
    expect(result.pools[0].episodes).toHaveLength(2);
    expect(result.pools[1].matched).toBe(false);
  });

  it("使用关键词搜索时不读取番剧标题", async () => {
    await listDanmakuPools(1, "自定义关键词");
    expect(mockSearch).toHaveBeenCalledWith("自定义关键词");
  });

  it("上游搜索失败时向上抛错", async () => {
    mockSearch.mockRejectedValue(new Error("rate limited"));
    await expect(listDanmakuPools(1)).rejects.toThrow("弹幕库搜索失败");
  });

  it("无 Bangumi 关联的番剧不返回候选池", async () => {
    const result = await listDanmakuPools(8);
    expect(result).toEqual({ configured: true, pools: [] });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("未配置凭证时返回空列表", async () => {
    await setCredentials("", "");
    const result = await listDanmakuPools(1);
    expect(result).toEqual({ configured: false, pools: [] });
  });
});

describe("getDanmakuComments", () => {
  /** 通过自动匹配拿到服务端签发的弹幕池凭证 */
  async function matchedToken() {
    const matched = await matchDanmakuPool(1, "1");
    const token = matched.pool?.token;
    expect(token).toBeTruthy();
    return token!;
  }

  it("凭证有效时转换并按时间排序，结果带缓存", async () => {
    mockComments.mockResolvedValue([
      { cid: 2, p: "5,1,16711680,0", m: "later" },
      { cid: 1, p: "1,5,16777215,0", m: "first" },
      { cid: 3, p: "bad", m: "drop" },
    ]);

    const token = await matchedToken();
    const comments = await getDanmakuComments(1, "500", "50001", token);
    expect(comments).toEqual([
      { time: 1, mode: 1, color: "#ffffff", text: "first" },
      { time: 5, mode: 0, color: "#ff0000", text: "later" },
    ]);

    await getDanmakuComments(1, "500", "50001", token);
    expect(mockComments).toHaveBeenCalledTimes(1);
  });

  it("非法节目编号直接拒绝", async () => {
    const token = await matchedToken();
    await expect(getDanmakuComments(1, "500", "abc", token)).rejects.toThrow(
      "节目编号不合法"
    );
    expect(mockComments).not.toHaveBeenCalled();
  });

  it("伪造凭证被拒绝", async () => {
    await matchedToken();
    await expect(
      getDanmakuComments(1, "500", "50001", "AAAAAAAAAAAAAAAAAAAAAAAA")
    ).rejects.toThrow("弹幕池校验失败");
    expect(mockComments).not.toHaveBeenCalled();
  });

  it("凭证不能跨番剧复用", async () => {
    const token = await matchedToken();
    await expect(getDanmakuComments(2, "500", "50001", token)).rejects.toThrow(
      "弹幕池校验失败"
    );
  });

  it("不属于该弹幕池的节目编号被拒绝", async () => {
    const token = await matchedToken();
    await expect(getDanmakuComments(1, "500", "999999", token)).rejects.toThrow(
      "弹幕池与当前番剧不匹配"
    );
    expect(mockComments).not.toHaveBeenCalled();
  });

  it("未配置凭证时抛出 DanmakuNotConfiguredError", async () => {
    await setCredentials("", "");
    await expect(
      getDanmakuComments(1, "500", "50001", "AAAAAAAAAAAAAAAAAAAAAAAA")
    ).rejects.toBeInstanceOf(DanmakuNotConfiguredError);
  });
});
