import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import {
  buildDanmakuSignature,
  DanmakuEpisodeGoneError,
  DanmakuNotConfiguredError,
  DanmakuRateLimitError,
  DanmakuUpstreamError,
  getDandanplayBangumi,
  getDandanplayComments,
  getDandanplayCredentials,
  matchDandanplayFile,
  probeDandanplayConnection,
  searchDandanplayAnime,
  setDandanplayCredentials,
} from "../../common/api-clients/dandanplay.js";

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

let server: http.Server;
let port = 0;
let requests: RecordedRequest[] = [];

const base = (token: string) => `http://127.0.0.1:${port}/${token}`;

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
  const chunks: Buffer[] = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const rawUrl = req.url ?? "/";
    const parsed = new URL(rawUrl, `http://127.0.0.1:${port}`);
    requests.push({
      method: req.method ?? "GET",
      url: rawUrl,
      headers: req.headers,
      body,
    });

    const path = parsed.pathname;

    if (path.startsWith("/slow-token/")) {
      setTimeout(() => {
        if (!res.writableEnded) {
          sendJson(res, 200, { success: true, errorCode: 0, animes: [] });
        }
      }, 600);
      return;
    }
    if (path.startsWith("/noauth-token/")) {
      sendJson(res, 401, { success: false, errorCode: 401, errorMessage: "Token 无效" });
      return;
    }
    if (path.startsWith("/forbidden-token/")) {
      sendJson(res, 403, { success: false, errorCode: 403, errorMessage: "Forbidden" });
      return;
    }
    if (path.startsWith("/html-token/")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><html><body>hello</body></html>");
      return;
    }
    if (path.startsWith("/rate-token/")) {
      sendJson(res, 429, { success: false, errorCode: 429, errorMessage: "Too Many Requests" });
      return;
    }
    if (!path.startsWith("/my-token/api/v2/")) {
      sendJson(res, 401, { success: false, errorCode: 401, errorMessage: "缺少 /my-token 路径" });
      return;
    }

    if (path === "/my-token/api/v2/search/anime" && req.method === "GET") {
      const keyword = parsed.searchParams.get("keyword") ?? "";
      if (keyword === "bad") {
        sendJson(res, 401, { success: false, errorCode: 401, errorMessage: "bad token" });
        return;
      }
      if (keyword === "forbidden") {
        sendJson(res, 403, { success: false, errorCode: 403, errorMessage: "forbidden" });
        return;
      }
      if (keyword === "rate") {
        sendJson(res, 429, { success: false, errorCode: 429, errorMessage: "busy" });
        return;
      }
      if (keyword === "html") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<html>not json</html>");
        return;
      }
      if (keyword === "biz") {
        sendJson(res, 200, { success: false, errorCode: 3, errorMessage: "应用不存在" });
        return;
      }
      sendJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        animes: [
          {
            animeId: 20,
            animeTitle: "测试番剧A (2024)【动漫】from bahamut",
            type: "tvseries",
            typeDescription: "动漫",
            imageUrl: "https://example.com/a.jpg",
            startDate: "2024-01-01T00:00:00+08:00",
            episodeCount: 12,
            source: "bahamut",
            aliases: ["テストA"],
            bangumiId: "123456",
          },
          {
            animeId: "21",
            animeTitle: "只有 ID 的条目",
          },
          { animeId: "", animeTitle: "缺 ID 应被丢弃" },
        ],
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
      sendJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        isMatched: fileName.includes("测试"),
        matches: fileName.includes("测试")
          ? [
              {
                episodeId: 2001,
                animeId: 20,
                animeTitle: "测试番剧A (2024)【动漫】from bahamut",
                episodeTitle: "第1话 开始",
                shift: 0,
              },
            ]
          : [],
      });
      return;
    }

    if (path === "/my-token/api/v2/bangumi/20" && req.method === "GET") {
      sendJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        bangumi: {
          animeId: 20,
          animeTitle: "测试番剧A (2024)【动漫】from bahamut",
          bangumiUrl: "https://bgm.tv/subject/123456",
          onlineDatabases: [{ name: "Bangumi", url: "https://bangumi.tv/subject/123456" }],
          episodes: [
            { episodeId: 2001, episodeNumber: 1, episodeTitle: "第1话 开始" },
            { episodeId: "2002", episodeNumber: "02", episodeTitle: "第2话 继续" },
          ],
        },
      });
      return;
    }
    if (path === "/my-token/api/v2/bangumi/404" && req.method === "GET") {
      sendJson(res, 404, { success: false, errorCode: 404, errorMessage: "not found" });
      return;
    }

    if (path === "/my-token/api/v2/comment/2001" && req.method === "GET") {
      sendJson(res, 200, {
        success: true,
        errorCode: 0,
        errorMessage: "",
        count: 1,
        comments: [{ cid: 1, p: "1.5,1,16777215,0", m: "原始弹幕" }],
      });
      return;
    }
    if (path === "/my-token/api/v2/comment/404" && req.method === "GET") {
      sendJson(res, 404, { success: false, errorCode: 404, errorMessage: "episode gone" });
      return;
    }
    if (path === "/my-token/api/v2/comment/429" && req.method === "GET") {
      sendJson(res, 429, { success: false, errorCode: 429, errorMessage: "rate limited" });
      return;
    }

    sendJson(res, 404, { success: false, errorCode: 404, errorMessage: "not found" });
  });
}

beforeAll(async () => {
  server = http.createServer(handleRequest);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  setDandanplayCredentials(null);
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  requests = [];
  setDandanplayCredentials({
    baseUrl: base("my-token"),
    appId: "",
    appSecret: "",
    signMode: false,
    tokenSecret: "internal-token-secret",
  });
});

describe("自建 danmu_api 免签名模式（真实 axios + 本地 HTTP stub）", () => {
  it("保留 /<TOKEN> 路径前缀且不发送任何签名请求头", async () => {
    const list = await searchDandanplayAnime("测试番剧A", { season: 1, episode: 3 });

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("GET");
    expect(requests[0].url).toContain("/my-token/api/v2/search/anime");
    expect(requests[0].url).toContain("keyword=");
    expect(requests[0].url).toContain("season=1");
    expect(requests[0].url).toContain("episode=3");
    expect(requests[0].headers["x-appid"]).toBeUndefined();
    expect(requests[0].headers["x-signature"]).toBeUndefined();
    expect(requests[0].headers["x-timestamp"]).toBeUndefined();

    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      animeId: "20",
      animeTitle: "测试番剧A (2024)【动漫】from bahamut",
      episodeCount: 12,
      source: "bahamut",
      aliases: ["テストA"],
    });
    expect(list[1].animeId).toBe("21");
  });

  it("POST /match 推送 JSON body 并归一化数字 ID", async () => {
    const result = await matchDandanplayFile("测试番剧A (2024) S01E01.mkv");
    expect(requests[0].method).toBe("POST");
    expect(requests[0].url).toContain("/my-token/api/v2/match");
    expect(JSON.parse(requests[0].body)).toEqual({
      fileName: "测试番剧A (2024) S01E01.mkv",
    });
    expect(result).toEqual({
      isMatched: true,
      matches: [
        {
          episodeId: "2001",
          animeId: "20",
          animeTitle: "测试番剧A (2024)【动漫】from bahamut",
          episodeTitle: "第1话 开始",
          type: null,
          typeDescription: null,
          imageUrl: null,
          url: null,
          shift: 0,
        },
      ],
    });
  });

  it("详情接口归一化剧集并在 404 时返回 null", async () => {
    const detail = await getDandanplayBangumi("20");
    expect(detail?.animeId).toBe("20");
    expect(detail?.bangumiUrl).toBe("https://bgm.tv/subject/123456");
    expect(detail?.episodes).toHaveLength(2);
    expect(detail?.episodes[0].episodeId).toBe("2001");
    expect(detail?.episodes[1]).toMatchObject({
      episodeId: "2002",
      episodeNumber: "02",
      episodeTitle: "第2话 继续",
    });

    await expect(getDandanplayBangumi("404")).resolves.toBeNull();
  });

  it("评论接口透传 chConvert 与 withRelated；404 抛过期错误、429 抛限流", async () => {
    const comments = await getDandanplayComments("2001", 1);
    expect(comments).toHaveLength(1);
    expect(requests[0].url).toContain("/my-token/api/v2/comment/2001");
    expect(requests[0].url).toContain("chConvert=1");
    expect(requests[0].url).toContain("withRelated=true");

    await expect(getDandanplayComments("404", 0)).rejects.toBeInstanceOf(
      DanmakuEpisodeGoneError,
    );
    await expect(getDandanplayComments("429", 0)).rejects.toBeInstanceOf(
      DanmakuRateLimitError,
    );
  });

  it("401 / 403 / 业务错误 / HTML 200 映射为清晰的上游错误", async () => {
    await expect(searchDandanplayAnime("bad")).rejects.toMatchObject({
      name: "DanmakuUpstreamError",
      status: 401,
    });
    try {
      await searchDandanplayAnime("bad");
    } catch (error) {
      expect(error).toBeInstanceOf(DanmakuUpstreamError);
      expect((error as Error).message).toContain("鉴权失败（HTTP 401）");
      expect((error as Error).message).toContain("/<TOKEN>");
    }

    await expect(searchDandanplayAnime("forbidden")).rejects.toMatchObject({
      status: 403,
    });
    await expect(searchDandanplayAnime("rate")).rejects.toBeInstanceOf(
      DanmakuRateLimitError,
    );
    await expect(searchDandanplayAnime("biz")).rejects.toMatchObject({
      name: "DanmakuUpstreamError",
      errorCode: 3,
    });
    await expect(searchDandanplayAnime("html")).rejects.toMatchObject({
      name: "DanmakuUpstreamError",
    });
  });

  it("未注入凭证时拒绝请求", async () => {
    setDandanplayCredentials(null);
    await expect(searchDandanplayAnime("测试")).rejects.toBeInstanceOf(
      DanmakuNotConfiguredError,
    );
    expect(requests).toHaveLength(0);
  });
});

describe("官方签名模式（真实 axios + 本地 HTTP stub）", () => {
  beforeEach(() => {
    setDandanplayCredentials({
      baseUrl: base("my-token"),
      appId: "app-123",
      appSecret: "secret-456",
      signMode: true,
      tokenSecret: "internal-token-secret",
    });
  });

  it("发送 X-AppId / X-Timestamp / X-Signature，签名路径不含 /<TOKEN> 前缀", async () => {
    await searchDandanplayAnime("测试番剧A");
    const headers = requests[0].headers;
    expect(headers["x-appid"]).toBe("app-123");
    const timestamp = Number(headers["x-timestamp"]);
    expect(Number.isFinite(timestamp)).toBe(true);
    expect(Math.abs(timestamp - Math.floor(Date.now() / 1000))).toBeLessThanOrEqual(5);
    expect(headers["x-signature"]).toBe(
      buildDanmakuSignature(
        "app-123",
        "secret-456",
        timestamp,
        "/api/v2/search/anime",
      ),
    );

    await matchDandanplayFile("测试番剧A S01E01.mkv");
    const matchHeaders = requests[1].headers;
    const matchTimestamp = Number(matchHeaders["x-timestamp"]);
    expect(matchHeaders["x-signature"]).toBe(
      buildDanmakuSignature(
        "app-123",
        "secret-456",
        matchTimestamp,
        "/api/v2/match",
      ),
    );
  });

  it("签名校验失败返回 401 时提示检查 AppId / AppSecret", async () => {
    await expect(searchDandanplayAnime("bad")).rejects.toThrow(/AppId \/ AppSecret/);
  });
});

describe("probeDandanplayConnection 毫秒级探针", () => {
  it("自建免签名成功：校验 animes 数组并记录耗时", async () => {
    const result = await probeDandanplayConnection({
      baseUrl: base("my-token"),
      appId: "",
      appSecret: "",
    });
    expect(result.ok).toBe(true);
    expect(result.upstreamMode).toBe("self_hosted");
    expect(result.message).toContain("连接正常");
    expect(result.message).toContain("免签名");
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(requests[0].url).toContain("/my-token/api/v2/search/anime");
    expect(requests[0].url).toContain("keyword=");
    expect(requests[0].headers["x-appid"]).toBeUndefined();
    expect(requests[0].headers["x-signature"]).toBeUndefined();
  });

  it("传入覆盖凭证时按签名模式探测，且不修改模块级 credentials", async () => {
    setDandanplayCredentials(null);
    const result = await probeDandanplayConnection({
      baseUrl: base("my-token"),
      appId: "app-123",
      appSecret: "secret-456",
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("签名");
    const headers = requests[0].headers;
    expect(headers["x-appid"]).toBe("app-123");
    const timestamp = Number(headers["x-timestamp"]);
    expect(headers["x-signature"]).toBe(
      buildDanmakuSignature(
        "app-123",
        "secret-456",
        timestamp,
        "/api/v2/search/anime",
      ),
    );
    expect(getDandanplayCredentials()).toBeNull();
  });

  it("官方域名缺 AppId/AppSecret 直接判失败且不请求网络", async () => {
    const result = await probeDandanplayConnection({
      baseUrl: "https://api.dandanplay.net",
      appId: "only-app",
      appSecret: "",
    });
    expect(result.ok).toBe(false);
    expect(result.upstreamMode).toBe("official");
    expect(result.message).toContain("AppId 与 AppSecret");
    expect(requests).toHaveLength(0);
  });

  it("漏 /<TOKEN> 返回 401 时明确提示路径前缀问题", async () => {
    const result = await probeDandanplayConnection({
      baseUrl: base("noauth-token"),
      appId: "",
      appSecret: "",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("鉴权失败（HTTP 401）");
    expect(result.message).toContain("/<TOKEN>");
  });

  it("签名模式 403 提示检查 AppId / AppSecret 或签名校验", async () => {
    const result = await probeDandanplayConnection({
      baseUrl: base("forbidden-token"),
      appId: "app-123",
      appSecret: "secret-456",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("HTTP 403");
    expect(result.message).toContain("AppId / AppSecret");
  });

  it("HTML 200 不误判成功", async () => {
    const result = await probeDandanplayConnection({
      baseUrl: base("html-token"),
      appId: "",
      appSecret: "",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/animes|兼容接口/);
  });

  it("HTTP 429 提示限流与 RATE_LIMIT_MAX_REQUESTS", async () => {
    const result = await probeDandanplayConnection({
      baseUrl: base("rate-token"),
      appId: "",
      appSecret: "",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("HTTP 429");
    expect(result.message).toContain("RATE_LIMIT_MAX_REQUESTS");
  });

  it("超时返回可读提示", async () => {
    const result = await probeDandanplayConnection(
      { baseUrl: base("slow-token"), appId: "", appSecret: "" },
      { timeoutMs: 120 },
    );
    expect(result.ok).toBe(false);
    expect(result.message).toContain("连接超时");
  });

  it("网络不可达返回可读错误；非法 baseUrl 直接报错", async () => {
    const closedServer = net.createServer();
    await new Promise<void>((resolve) => closedServer.listen(0, "127.0.0.1", resolve));
    const closedPort = (closedServer.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closedServer.close(() => resolve()));

    const unreachable = await probeDandanplayConnection({
      baseUrl: `http://127.0.0.1:${closedPort}/token`,
      appId: "",
      appSecret: "",
    });
    expect(unreachable.ok).toBe(false);
    expect(unreachable.message).toMatch(/网络错误|连接失败/);

    const invalid = await probeDandanplayConnection({
      baseUrl: "ftp://example.com",
      appId: "",
      appSecret: "",
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.latencyMs).toBe(0);
    expect(invalid.message).toContain("http / https");
  });
});
