import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";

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

import supertest from "supertest";
import app from "../../app.js";
import cache from "../../common/cache.js";
import { updateDanmakuSettings } from "../../services/v2/anime/danmaku-settings.js";

const request = supertest(app);
const TS = Date.now();
let token: string;

beforeAll(async () => {
  await updateDanmakuSettings({
    host: "http://127.0.0.1:8788",
    appId: "test-app",
    appSecret: "test-secret",
  });
  await request.post("/v2/user/register").send({
    email: `danmaku_${TS}@t.com`,
    password: "Danmaku11",
    name: `danmaku_${TS}`,
    inviteCode: "TESTCODE001",
  });
  const loginRes = await request.post("/v2/user/login").send({
    account: `danmaku_${TS}`,
    password: "Danmaku11",
  });
  token = loginRes.body.data.token.value;
});

beforeEach(() => {
  cache.dandanplay = {};
  mockSearch.mockReset();
  mockDetail.mockReset();
  mockComments.mockReset();

  mockSearch.mockResolvedValue([
    {
      animeId: "500",
      animeTitle: "测试番剧A",
      imageUrl: null,
      episodes: [{ episodeId: "50001", episodeTitle: "第1话", episodeNumber: "1" }],
    },
  ]);
  mockDetail.mockResolvedValue({
    animeId: "500",
    animeTitle: "测试番剧A",
    imageUrl: null,
    bangumiUrl: "https://bangumi.tv/subject/123456",
    onlineDatabases: [],
    episodes: [
      { episodeId: "50001", episodeTitle: "第1话", episodeNumber: "1" },
      { episodeId: "50002", episodeTitle: "第2话", episodeNumber: "2" },
    ],
  });
  mockComments.mockResolvedValue([
    { cid: 1, p: "1,1,16777215,0", m: "第一条" },
  ]);
});

describe("GET /v2/anime/danmaku/* 鉴权与校验", () => {
  it("未登录应返回 401", async () => {
    const res = await request.get("/v2/anime/danmaku/match").query({
      id: 1,
      episode: "1",
    });
    expect(res.status).toBe(401);
  });

  it("缺少 episode 应返回 400", async () => {
    const res = await request
      .get("/v2/anime/danmaku/match")
      .set("Authorization", token)
      .query({ id: 1 });
    expect(res.status).toBe(400);
  });

  it("节目编号非法应返回 400", async () => {
    const res = await request
      .get("/v2/anime/danmaku/comment")
      .set("Authorization", token)
      .query({ episodeId: "abc" });
    expect(res.status).toBe(400);
  });
});

describe("GET /v2/anime/danmaku/match", () => {
  it("自动匹配到弹幕池", async () => {
    const res = await request
      .get("/v2/anime/danmaku/match")
      .set("Authorization", token)
      .query({ id: 1, episode: "2" });

    expect(res.status).toBe(200);
    expect(res.body.data.available).toBe(true);
    expect(res.body.data.bgmID).toBe(123456);
    expect(res.body.data.pool.episodeId).toBe("50002");
  });

  it("无 Bangumi 关联的番剧返回 no_bangumi", async () => {
    const res = await request
      .get("/v2/anime/danmaku/match")
      .set("Authorization", token)
      .query({ id: 8, episode: "1" });

    expect(res.status).toBe(200);
    expect(res.body.data.available).toBe(false);
    expect(res.body.data.reason).toBe("no_bangumi");
  });

  it("番剧不存在应返回 404", async () => {
    const res = await request
      .get("/v2/anime/danmaku/match")
      .set("Authorization", token)
      .query({ id: 99999, episode: "1" });
    expect(res.status).toBe(404);
  });
});

describe("GET /v2/anime/danmaku/pools", () => {
  it("返回候选弹幕池并标记精确匹配项", async () => {
    const res = await request
      .get("/v2/anime/danmaku/pools")
      .set("Authorization", token)
      .query({ id: 1 });

    expect(res.status).toBe(200);
    expect(res.body.data.configured).toBe(true);
    expect(res.body.data.matchedAnimeId).toBe("500");
    expect(res.body.data.pools[0].matched).toBe(true);
  });

  it("无 Bangumi 关联的番剧返回空候选", async () => {
    const res = await request
      .get("/v2/anime/danmaku/pools")
      .set("Authorization", token)
      .query({ id: 8 });

    expect(res.status).toBe(200);
    expect(res.body.data.pools).toEqual([]);
  });
});

describe("GET /v2/anime/danmaku/comment", () => {
  it("返回转换后的弹幕列表", async () => {
    const match = await request
      .get("/v2/anime/danmaku/match")
      .set("Authorization", token)
      .query({ id: 1, episode: "1" });
    const pool = match.body.data.pool;

    const res = await request
      .get("/v2/anime/danmaku/comment")
      .set("Authorization", token)
      .query({
        id: 1,
        animeId: pool.animeId,
        episodeId: pool.episodeId,
        token: pool.token,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.episodeId).toBe(pool.episodeId);
    expect(res.body.data.count).toBe(1);
    expect(res.body.data.comments[0]).toEqual({
      time: 1,
      mode: 0,
      color: "#ffffff",
      text: "第一条",
    });
  });

  it("凭证被篡改应返回 400", async () => {
    const res = await request
      .get("/v2/anime/danmaku/comment")
      .set("Authorization", token)
      .query({
        id: 1,
        animeId: "500",
        episodeId: "50001",
        token: "AAAAAAAAAAAAAAAAAAAAAAAA",
      });
    expect(res.status).toBe(400);
    expect(mockComments).not.toHaveBeenCalled();
  });
});
