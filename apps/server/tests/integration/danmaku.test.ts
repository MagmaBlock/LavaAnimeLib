import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import supertest from "supertest";
import { inArray } from "drizzle-orm";
import app from "../../app.js";
import cache from "../../common/cache.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { settings } from "../../common/database/schema/settings.js";
import { updateUserData } from "../../services/v2/user/profile.js";
import {
  getSiteSetting,
  setSiteSetting,
} from "../../services/v2/site/setting.js";
import {
  DANMAKU_SETTINGS_KEY,
  LEGACY_DANMAKU_SETTINGS_KEY,
  refreshDanmakuSettings,
} from "../../services/v2/anime/danmaku-settings.js";
import { setDandanplayCredentials } from "../../common/api-clients/dandanplay.js";

const request = supertest(app);
const TS = Date.now();

interface StubRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

let stubServer: http.Server;
let stubPort = 0;
let stubRequests: StubRequest[] = [];
let plainToken = "";
let adminToken = "";

const stubBase = () => `http://127.0.0.1:${stubPort}`;

function stubJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function handleStub(req: http.IncomingMessage, res: http.ServerResponse): void {
  const chunks: Buffer[] = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const rawUrl = req.url ?? "/";
    const parsed = new URL(rawUrl, `http://127.0.0.1:${stubPort}`);
    stubRequests.push({
      method: req.method ?? "GET",
      url: rawUrl,
      headers: req.headers,
      body,
    });
    const path = parsed.pathname;

    if (path.startsWith("/bad-token/")) {
      stubJson(res, 401, {
        success: false,
        errorCode: 401,
        errorMessage: "Token required",
      });
      return;
    }
    if (path.startsWith("/html-token/")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><html><body>not an api</body></html>");
      return;
    }
    if (!path.startsWith("/my-token/api/v2/")) {
      stubJson(res, 401, {
        success: false,
        errorCode: 401,
        errorMessage: "缺少 /my-token 路径",
      });
      return;
    }

    if (path === "/my-token/api/v2/search/anime" && req.method === "GET") {
      const keyword = parsed.searchParams.get("keyword") ?? "";
      if (keyword === "") {
        stubJson(res, 200, {
          success: true,
          errorCode: 0,
          errorMessage: "",
          animes: [],
        });
        return;
      }
      if (keyword === "手动") {
        stubJson(res, 200, {
          success: true,
          errorCode: 0,
          errorMessage: "",
          animes: [
            {
              animeId: 77,
              animeTitle: "测试番剧A 手动版 (2024)【动漫】from bahamut",
              startDate: "2024-01-01T00:00:00+08:00",
              episodeCount: 12,
              source: "bahamut",
            },
          ],
        });
        return;
      }
      if (keyword.includes("测试番剧A") || keyword === "テストA") {
        stubJson(res, 200, {
          success: true,
          errorCode: 0,
          errorMessage: "",
          animes: [
            {
              animeId: 20,
              animeTitle: "测试番剧A (2024)【动漫】from bahamut",
              startDate: "2024-01-01T00:00:00+08:00",
              episodeCount: 12,
              source: "bahamut",
            },
            {
              animeId: 21,
              animeTitle: "测试番剧A (2024)【动漫】from bilibili",
              startDate: "2024-01-01T00:00:00+08:00",
              episodeCount: 12,
              source: "bilibili",
            },
          ],
        });
        return;
      }
      stubJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        animes: [],
      });
      return;
    }

    if (path === "/my-token/api/v2/match" && req.method === "POST") {
      let fileName = "";
      try {
        fileName = (JSON.parse(body) as { fileName?: string }).fileName ?? "";
      } catch {
        fileName = "";
      }
      const matched =
        fileName.includes("测试番剧A") && fileName.includes("S01E01");
      stubJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        isMatched: matched,
        matches: matched
          ? [
              {
                episodeId: 2001,
                animeId: 20,
                animeTitle: "测试番剧A (2024)【动漫】from bahamut",
                episodeTitle: "第1话 开始",
              },
            ]
          : [],
      });
      return;
    }

    if (path === "/my-token/api/v2/bangumi/20" && req.method === "GET") {
      stubJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        bangumi: {
          animeId: 20,
          animeTitle: "测试番剧A (2024)【动漫】from bahamut",
          bangumiUrl: "https://bgm.tv/subject/123456",
          episodes: [
            { episodeId: 2001, episodeNumber: 1, episodeTitle: "第1话 开始" },
            { episodeId: 2002, episodeNumber: "2", episodeTitle: "第2话 继续" },
          ],
        },
      });
      return;
    }
    if (path === "/my-token/api/v2/comment/2001" && req.method === "GET") {
      stubJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        count: 2,
        comments: [
          { cid: 2, p: "3,1,16777215,0", m: "弹幕B" },
          { cid: 1, p: "1,5,255,0", m: "弹幕A" },
        ],
      });
      return;
    }
    if (path === "/my-token/api/v2/comment/2002" && req.method === "GET") {
      stubJson(res, 404, {
        success: false,
        errorCode: 404,
        errorMessage: "episode gone after restart",
      });
      return;
    }

    stubJson(res, 404, {
      success: false,
      errorCode: 404,
      errorMessage: "not found",
    });
  });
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

async function configureSelfHostedApi(extra: Record<string, unknown> = {}) {
  return request
    .post("/v2/admin/danmaku/settings")
    .set("Authorization", adminToken)
    .send({
      enabled: true,
      baseUrl: `${stubBase()}/my-token`,
      appId: "",
      appSecret: "",
      clearAppSecret: true,
      chConvert: 0,
      cacheTtlMinutes: 30,
      ...extra,
    });
}

function stubCalls(pathPart: string) {
  return stubRequests.filter((item) => item.url.includes(pathPart));
}

beforeAll(async () => {
  stubServer = http.createServer(handleStub);
  await new Promise<void>((resolve) =>
    stubServer.listen(0, "127.0.0.1", resolve),
  );
  stubPort = (stubServer.address() as AddressInfo).port;

  await clearSettingsRows();
  cache.dandanplay = {};
  await refreshDanmakuSettings(true);
  await clearSettingsRows();

  const plainCode = `DM_PLAIN_${TS}`;
  const adminCode = `DM_ADMIN_${TS}`;
  await db.insert(inviteCode).values([
    { code: plainCode, code_creator: 1, expiration_time: null },
    { code: adminCode, code_creator: 1, expiration_time: null },
  ]);

  await request.post("/v2/user/register").send({
    email: `dm_plain_${TS}@t.com`,
    password: "DanmakuPlain11",
    name: `dm_plain_${TS}`,
    inviteCode: plainCode,
  });
  const plainLogin = await request.post("/v2/user/login").send({
    account: `dm_plain_${TS}`,
    password: "DanmakuPlain11",
  });
  plainToken = plainLogin.body.data.token.value;

  await request.post("/v2/user/register").send({
    email: `dm_admin_${TS}@t.com`,
    password: "DanmakuAdmin11",
    name: `dm_admin_${TS}`,
    inviteCode: adminCode,
  });
  const adminLogin = await request.post("/v2/user/login").send({
    account: `dm_admin_${TS}`,
    password: "DanmakuAdmin11",
  });
  adminToken = adminLogin.body.data.token.value;
  await updateUserData(
    { permission: { admin: true } },
    adminLogin.body.data.user.id,
  );
});

afterAll(async () => {
  await clearSettingsRows();
  cache.dandanplay = {};
  setDandanplayCredentials(null);
  stubServer.closeAllConnections?.();
  await new Promise<void>((resolve) => stubServer.close(() => resolve()));
});

describe("弹幕接口鉴权与参数校验", () => {
  it("播放页弹幕接口未登录返回 401", async () => {
    const match = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1, episode: "1" });
    expect(match.status).toBe(401);

    const pools = await request.get("/v2/anime/danmaku/pools").query({ id: 1 });
    expect(pools.status).toBe(401);

    const episodes = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "20" });
    expect(episodes.status).toBe(401);

    const comment = await request
      .get("/v2/anime/danmaku/comment")
      .query({
        id: 1,
        animeId: "20",
        episodeId: "2001",
        token: "aaaaaaaaaaaaaaaa",
      });
    expect(comment.status).toBe(401);
  });

  it("后台弹幕源接口普通用户与未登录均返回 403", async () => {
    const urls: Array<[string, "get" | "post"]> = [
      ["/v2/admin/danmaku/settings", "get"],
      ["/v2/admin/danmaku/settings", "post"],
      ["/v2/admin/danmaku/test", "post"],
    ];
    for (const [url, method] of urls) {
      const unauth = await request[method](url);
      expect(unauth.status).toBe(403);
      const plain = await request[method](url).set("Authorization", plainToken);
      expect(plain.status).toBe(403);
    }
  });

  it("参数非法返回 400，番剧不存在返回 404", async () => {
    const missingEpisode = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1 })
      .set("Authorization", plainToken);
    expect(missingEpisode.status).toBe(400);

    const badId = await request
      .get("/v2/anime/danmaku/pools")
      .query({ id: "abc" })
      .set("Authorization", plainToken);
    expect(badId.status).toBe(400);

    const badAnimeId = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "abc" })
      .set("Authorization", plainToken);
    expect(badAnimeId.status).toBe(400);

    const shortToken = await request
      .get("/v2/anime/danmaku/comment")
      .query({ id: 1, animeId: "20", episodeId: "2001", token: "short" })
      .set("Authorization", plainToken);
    expect(shortToken.status).toBe(400);

    const missingAnime = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 99999, episode: "1" })
      .set("Authorization", plainToken);
    expect(missingAnime.status).toBe(404);
    expect(missingAnime.body.message).toBe("番剧不存在");

    const missingPools = await request
      .get("/v2/anime/danmaku/pools")
      .query({ id: 99999 })
      .set("Authorization", plainToken);
    expect(missingPools.status).toBe(404);

    const missingEpisodes = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 99999, animeId: "20" })
      .set("Authorization", plainToken);
    expect(missingEpisodes.status).toBe(404);
  });
});

describe("后台弹幕源设置接口", () => {
  it("未保存时返回默认值且不泄露密钥 / tokenSecret", async () => {
    await clearSettingsRows();
    const res = await request
      .get("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      enabled: true,
      baseUrl: "https://api.dandanplay.net",
      appId: "",
      hasAppSecret: false,
      chConvert: 0,
      cacheTtlMinutes: 30,
      configured: false,
      upstreamMode: "official",
      authMode: "none",
      lastTestAt: null,
      lastTestOk: null,
      lastTestMessage: null,
    });
    expect("appSecret" in res.body.data).toBe(false);
    expect("tokenSecret" in res.body.data).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain("tokenSecret");
  });

  it("覆盖值测试连接走毫秒级探针并保留 /my-token，不写 lastTest*", async () => {
    stubRequests = [];
    const res = await request
      .post("/v2/admin/danmaku/test")
      .set("Authorization", adminToken)
      .send({ baseUrl: `${stubBase()}/my-token`, appId: "", appSecret: "" });
    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(true);
    expect(res.body.data.upstreamMode).toBe("self_hosted");
    expect(res.body.data.message).toContain("免签名");
    expect(typeof res.body.data.latencyMs).toBe("number");
    expect(res.body.data.lastTestAt).toBeUndefined();

    expect(stubRequests).toHaveLength(1);
    expect(stubRequests[0].url).toContain("/my-token/api/v2/search/anime");
    expect(stubRequests[0].url).toContain("keyword=");
    expect(stubRequests[0].headers["x-appid"]).toBeUndefined();
    expect(stubRequests[0].headers["x-signature"]).toBeUndefined();

    const view = await request
      .get("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken);
    expect(view.body.data.lastTestAt).toBeNull();
  });

  it("保存自建免签名配置→密钥脱敏→空 body 测试写回 lastTest*", async () => {
    const save = await configureSelfHostedApi({
      baseUrl: `${stubBase()}/my-token/api/v2/`,
      chConvert: 1,
      cacheTtlMinutes: 15,
    });
    expect(save.status).toBe(200);
    expect(save.body.data).toMatchObject({
      enabled: true,
      baseUrl: `${stubBase()}/my-token`,
      appId: "",
      hasAppSecret: false,
      chConvert: 1,
      cacheTtlMinutes: 15,
      configured: true,
      upstreamMode: "self_hosted",
      authMode: "none",
    });
    expect(JSON.stringify(save.body)).not.toContain("appSecret");
    expect(JSON.stringify(save.body)).not.toContain("tokenSecret");

    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored.appSecret).toBe("");
    expect(typeof stored.tokenSecret).toBe("string");
    expect((stored.tokenSecret as string).length).toBe(64);

    stubRequests = [];
    const testRes = await request
      .post("/v2/admin/danmaku/test")
      .set("Authorization", adminToken);
    expect(testRes.status).toBe(200);
    expect(testRes.body.data.ok).toBe(true);
    expect(testRes.body.data.lastTestAt).toBeTruthy();
    expect(stubRequests[0].url).toContain("/my-token/api/v2/search/anime");

    const view = await request
      .get("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken);
    expect(view.body.data.lastTestOk).toBe(true);
    expect(view.body.data.lastTestAt).toBe(testRes.body.data.lastTestAt);
    expect(view.body.data.lastTestMessage).toContain("连接正常");
    expect(JSON.stringify(view.body)).not.toContain(
      stored.tokenSecret as string,
    );
  });

  it("漏 Token 401 返回清晰报错且不覆盖已保存 lastTestMessage；非法 baseUrl 保存 400", async () => {
    const before = await request
      .get("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken);
    const previousLastTest = before.body.data.lastTestMessage;
    expect(previousLastTest).toContain("连接正常");

    const failed = await request
      .post("/v2/admin/danmaku/test")
      .set("Authorization", adminToken)
      .send({ baseUrl: `${stubBase()}/bad-token` });
    expect(failed.status).toBe(200);
    expect(failed.body.data.ok).toBe(false);
    expect(failed.body.data.message).toContain("鉴权失败（HTTP 401）");
    expect(failed.body.data.message).toContain("/<TOKEN>");

    const after = await request
      .get("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken);
    expect(after.body.data.lastTestMessage).toBe(previousLastTest);
    expect(after.body.data.lastTestOk).toBe(true);

    const html = await request
      .post("/v2/admin/danmaku/test")
      .set("Authorization", adminToken)
      .send({ baseUrl: `${stubBase()}/html-token` });
    expect(html.status).toBe(200);
    expect(html.body.data.ok).toBe(false);
    expect(html.body.data.message).toMatch(/animes|兼容接口/);

    const invalid = await request
      .post("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken)
      .send({ baseUrl: "ftp://bad.example.com" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.message).toContain("http / https");

    const unchanged = await request
      .get("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken);
    expect(unchanged.body.data.baseUrl).toBe(`${stubBase()}/my-token`);
  });

  it("appSecret 永不回传，留空不覆盖，clearAppSecret 才清除", async () => {
    const first = await request
      .post("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken)
      .send({
        enabled: true,
        baseUrl: "https://api.dandanplay.net",
        appId: "app-int",
        appSecret: "super-secret-value",
        clearAppSecret: false,
      });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      appId: "app-int",
      hasAppSecret: true,
      configured: true,
      upstreamMode: "official",
      authMode: "signature",
    });
    expect(JSON.stringify(first.body)).not.toContain("super-secret-value");
    expect("appSecret" in first.body.data).toBe(false);

    const keep = await request
      .post("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken)
      .send({ appId: "app-int-2", appSecret: "" });
    expect(keep.status).toBe(200);
    expect(keep.body.data.hasAppSecret).toBe(true);
    expect(keep.body.data.appId).toBe("app-int-2");
    let stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored.appSecret).toBe("super-secret-value");

    const cleared = await request
      .post("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken)
      .send({ clearAppSecret: true });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.hasAppSecret).toBe(false);
    expect(cleared.body.data.configured).toBe(false);
    expect(cleared.body.data.authMode).toBe("none");
    stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored.appSecret).toBe("");
  });
});

describe("播放页弹幕接口（真实 axios 对接本地 mock danmu_api）", () => {
  beforeEach(async () => {
    const res = await configureSelfHostedApi();
    expect(res.status).toBe(200);
    stubRequests = [];
  });

  it("自动匹配 → 换源候选 → 懒加载剧集 → 拉取弹幕全链路", async () => {
    const match = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1, episode: "1" })
      .set("Authorization", plainToken);
    expect(match.status).toBe(200);
    expect(match.body.data).toMatchObject({
      configured: true,
      enabled: true,
      available: true,
      bgmID: 123456,
    });
    expect(match.body.data.pool).toMatchObject({
      animeId: "20",
      animeTitle: "测试番剧A",
      episodeId: "2001",
      episodeNumber: "1",
      episodeTitle: "第1话 开始",
    });
    const token = match.body.data.pool.token as string;
    expect(typeof token).toBe("string");
    expect(token.split(".")).toHaveLength(2);

    const matchReq = stubCalls("/api/v2/match")[0];
    expect(JSON.parse(matchReq.body)).toEqual({
      fileName: "测试番剧A (2024) S01E01.mkv",
    });
    expect(matchReq.headers["x-appid"]).toBeUndefined();
    expect(matchReq.headers["x-signature"]).toBeUndefined();

    const pools = await request
      .get("/v2/anime/danmaku/pools")
      .query({ id: 1 })
      .set("Authorization", plainToken);
    expect(pools.status).toBe(200);
    expect(pools.body.data.bgmID).toBe(123456);
    // 动漫原生平台加权后 bilibili(12) 略高于 bahamut(10)，推荐候选为 bilibili
    expect(pools.body.data.matchedAnimeId).toBe("21");
    expect(pools.body.data.suggestedAnimeId).toBe("21");
    expect(pools.body.data.pools).toHaveLength(2);
    expect(pools.body.data.pools[0]).toMatchObject({
      animeId: "21",
      title: "测试番剧A",
      source: "bilibili",
      year: 2024,
      episodeCount: 12,
      matched: true,
    });
    expect(pools.body.data.pools[1]).toMatchObject({
      animeId: "20",
      source: "bahamut",
      matched: false,
    });

    const manual = await request
      .get("/v2/anime/danmaku/pools")
      .query({ id: 1, keyword: "手动" })
      .set("Authorization", plainToken);
    expect(manual.status).toBe(200);
    expect(manual.body.data.keyword).toBe("手动");
    expect(manual.body.data.pools).toHaveLength(1);
    expect(manual.body.data.pools[0]).toMatchObject({
      animeId: "77",
      title: "测试番剧A 手动版",
      source: "bahamut",
      year: 2024,
      matched: true,
    });

    const beforeNoBgm = stubRequests.length;
    const noBgmPools = await request
      .get("/v2/anime/danmaku/pools")
      .query({ id: 8 })
      .set("Authorization", plainToken);
    expect(noBgmPools.status).toBe(200);
    expect(noBgmPools.body.data).toMatchObject({
      configured: true,
      enabled: true,
      bgmID: null,
      suggestedAnimeId: null,
      matchedAnimeId: null,
      pools: [],
    });
    expect(stubRequests.length).toBe(beforeNoBgm);

    const episodes = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "20", episode: "1" })
      .set("Authorization", plainToken);
    expect(episodes.status).toBe(200);
    expect(episodes.body.data).toMatchObject({
      animeId: "20",
      animeTitle: "测试番剧A",
      matchedEpisodeId: "2001",
    });
    expect(episodes.body.data.episodes).toHaveLength(2);
    expect(episodes.body.data.episodes[1]).toMatchObject({
      episodeId: "2002",
      episodeNumber: "2",
      episodeTitle: "第2话 继续",
    });

    const missingDetail = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "999" })
      .set("Authorization", plainToken);
    expect(missingDetail.status).toBe(400);
    expect(missingDetail.body.message).toBe("弹幕池不存在或已失效，请重新搜索");

    stubRequests = [];
    const comment = await request
      .get("/v2/anime/danmaku/comment")
      .query({ id: 1, animeId: "20", episodeId: "2001", token })
      .set("Authorization", plainToken);
    expect(comment.status).toBe(200);
    expect(comment.body.data.episodeId).toBe("2001");
    expect(comment.body.data.count).toBe(2);
    expect(comment.body.data.comments).toEqual([
      { time: 1, mode: 1, color: "#0000ff", text: "弹幕A" },
      { time: 3, mode: 0, color: "#ffffff", text: "弹幕B" },
    ]);

    const commentReqs = stubCalls("/api/v2/comment/2001");
    expect(commentReqs).toHaveLength(1);
    expect(commentReqs[0].url).toContain("withRelated=true");
    expect(commentReqs[0].url).toContain("chConvert=0");

    // 缓存命中：第二次不请求上游
    const cached = await request
      .get("/v2/anime/danmaku/comment")
      .query({ id: 1, animeId: "20", episodeId: "2001", token })
      .set("Authorization", plainToken);
    expect(cached.status).toBe(200);
    expect(cached.body.data.count).toBe(2);
    expect(stubCalls("/api/v2/comment/2001")).toHaveLength(1);

    // token 校验错误
    const tampered = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
    const badToken = await request
      .get("/v2/anime/danmaku/comment")
      .query({ id: 1, animeId: "20", episodeId: "2001", token: tampered })
      .set("Authorization", plainToken);
    expect(badToken.status).toBe(400);
    expect(badToken.body.message).toBe("弹幕凭证无效");

    const wrongEpisode = await request
      .get("/v2/anime/danmaku/comment")
      .query({ id: 1, animeId: "20", episodeId: "2002", token })
      .set("Authorization", plainToken);
    expect(wrongEpisode.status).toBe(400);
    expect(wrongEpisode.body.message).toBe("弹幕凭证与当前剧集不匹配");
  });

  it("上游 404 漂移返回 400 DANMAKU_EPISODE_EXPIRED 并清 map/detail 缓存触发重匹配", async () => {
    const match = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1, episode: "1" })
      .set("Authorization", plainToken);
    expect(match.status).toBe(200);
    expect(stubCalls("/api/v2/match")).toHaveLength(1);

    const episodes = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "20", episode: "1" })
      .set("Authorization", plainToken);
    expect(episodes.status).toBe(200);
    expect(stubCalls("/api/v2/bangumi/20")).toHaveLength(1);
    const episode2002Token = episodes.body.data.episodes.find(
      (item: { episodeId: string }) => item.episodeId === "2002",
    ).token as string;

    const expired = await request
      .get("/v2/anime/danmaku/comment")
      .query({
        id: 1,
        animeId: "20",
        episodeId: "2002",
        token: episode2002Token,
      })
      .set("Authorization", plainToken);
    expect(expired.status).toBe(400);
    expect(expired.body.code).toBe(400);
    expect(expired.body.message).toBe("DANMAKU_EPISODE_EXPIRED");

    // map 缓存已清：重新匹配会再次请求上游 /match
    const rematch = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1, episode: "1" })
      .set("Authorization", plainToken);
    expect(rematch.status).toBe(200);
    expect(rematch.body.data.available).toBe(true);
    expect(stubCalls("/api/v2/match")).toHaveLength(2);

    // detail 缓存已清：重新拉取剧集列表会再次请求 /bangumi/20
    const episodesAgain = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "20", episode: "1" })
      .set("Authorization", plainToken);
    expect(episodesAgain.status).toBe(200);
    expect(stubCalls("/api/v2/bangumi/20")).toHaveLength(2);
  });

  it("禁用 / 官方缺凭证 / 无 bgmid 的服务端行为", async () => {
    // 禁用
    await configureSelfHostedApi({ enabled: false });
    const disabledMatch = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1, episode: "1" })
      .set("Authorization", plainToken);
    expect(disabledMatch.status).toBe(200);
    expect(disabledMatch.body.data).toEqual({
      configured: true,
      enabled: false,
      available: false,
      reason: "disabled",
      bgmID: 123456,
    });
    const disabledPools = await request
      .get("/v2/anime/danmaku/pools")
      .query({ id: 1 })
      .set("Authorization", plainToken);
    expect(disabledPools.body.data.pools).toEqual([]);
    expect(disabledPools.body.data.enabled).toBe(false);

    const disabledEpisodes = await request
      .get("/v2/anime/danmaku/pool-episodes")
      .query({ id: 1, animeId: "20" })
      .set("Authorization", plainToken);
    expect(disabledEpisodes.status).toBe(500);
    expect(disabledEpisodes.body.message).toBe("弹幕功能已关闭");

    const disabledComment = await request
      .get("/v2/anime/danmaku/comment")
      .query({
        id: 1,
        animeId: "20",
        episodeId: "2001",
        token: "aaaaaaaaaaaaaaaa",
      })
      .set("Authorization", plainToken);
    expect(disabledComment.status).toBe(500);
    expect(disabledComment.body.message).toBe("弹幕功能已关闭");

    // 官方缺凭证
    const official = await request
      .post("/v2/admin/danmaku/settings")
      .set("Authorization", adminToken)
      .send({
        enabled: true,
        baseUrl: "https://api.dandanplay.net",
        appId: "",
        appSecret: "",
        clearAppSecret: true,
      });
    expect(official.status).toBe(200);
    expect(official.body.data.configured).toBe(false);
    const unconfigured = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 1, episode: "1" })
      .set("Authorization", plainToken);
    expect(unconfigured.status).toBe(200);
    expect(unconfigured.body.data).toEqual({
      configured: false,
      enabled: true,
      available: false,
      reason: "not_configured",
      bgmID: 123456,
    });

    // 无 bgmid：严格限制不调上游
    await configureSelfHostedApi();
    stubRequests = [];
    const noBangumi = await request
      .get("/v2/anime/danmaku/match")
      .query({ id: 8, episode: "1" })
      .set("Authorization", plainToken);
    expect(noBangumi.status).toBe(200);
    expect(noBangumi.body.data).toEqual({
      configured: true,
      enabled: true,
      available: false,
      reason: "no_bangumi",
      bgmID: null,
    });
    expect(stubRequests).toHaveLength(0);
  });

  it("后台通用 site-setting 接口不拦截 danmakuSettings（PR #26 红线）", async () => {
    const rawValue = {
      enabled: true,
      baseUrl: `${stubBase()}/my-token`,
      appId: "compat-app",
      appSecret: "compat-secret",
    };
    await setSiteSetting(DANMAKU_SETTINGS_KEY, rawValue);
    const adminGet = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: DANMAKU_SETTINGS_KEY })
      .set("Authorization", adminToken);
    expect(adminGet.status).toBe(200);
    expect(adminGet.body.data).toEqual(rawValue);

    const publicGet = await request
      .get("/v2/site/setting/get")
      .query({ key: DANMAKU_SETTINGS_KEY });
    expect(publicGet.status).toBe(404);
    expect(JSON.stringify(publicGet.body)).not.toContain("compat-secret");
  });
});
