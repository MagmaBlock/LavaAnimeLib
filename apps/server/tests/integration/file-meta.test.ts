import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { and, eq } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { driveEndpoints } from "../../common/database/schema/drive-endpoint.js";
import { drives } from "../../common/database/schema/drive.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { fileProbe } from "../../common/database/schema/file-probe.js";
import { PROBE_ENGINE_VERSION } from "../../common/media/media-probe.js";
import { getFileProbeMeta } from "../../services/v2/anime/file-probe.js";

const request = supertest(app);
const DRIVE_ID = "PRB";
const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/probe");
const fixtureByName: Record<string, string> = {
  "/fast.mp4": "avc-aac-faststart.mp4",
  "/nonfast.mp4": "avc-aac-nonfaststart.mp4",
  "/hi10p.mkv": "hi10p-aac.mkv",
  "/ac3.mkv": "avc-ac3.mkv",
  "/full.mp4": "avc-aac-faststart.mp4",
  "/fail.mp4": "avc-aac-faststart.mp4",
  "/old-ok.mp4": "avc-aac-faststart.mp4",
  "/old-broken.mp4": "avc-aac-faststart.mp4",
  "/old-partial.mkv": "hi10p-aac.mkv",
};
const FIXED_MODIFIED = new Date("2026-01-01T00:00:00.000Z");

let token: string;
let server: http.Server;
let serverMode: "range" | "full" | "error" = "range";
const requestCounts = new Map<string, number>();

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const urlPath = new URL(req.url ?? "/", "http://localhost").pathname.replace(/^\/d\/root/, "");
    requestCounts.set(urlPath, (requestCounts.get(urlPath) ?? 0) + 1);

    if (serverMode === "error" || urlPath.includes("fail")) {
      res.statusCode = 500;
      res.end("boom");
      return;
    }

    const fixture = fixtureByName[urlPath];
    if (!fixture) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    const filePath = path.join(FIXTURES, fixture);
    const stat = fs.statSync(filePath);

    if (serverMode === "full") {
      res.statusCode = 200;
      res.setHeader("Content-Length", String(stat.size));
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
    res.setHeader("Content-Length", String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const host = `http://127.0.0.1:${address.port}`;

  await db.delete(fileProbe).where(eq(fileProbe.driveId, DRIVE_ID));
  await db.delete(fileIndex).where(eq(fileIndex.driveId, DRIVE_ID));
  await db.delete(driveEndpoints).where(eq(driveEndpoints.driveId, DRIVE_ID));
  await db.delete(drives).where(eq(drives.id, DRIVE_ID));

  await db.insert(drives).values({
    id: DRIVE_ID,
    name: "探针测试节点",
    description: "",
    type: "alist",
    config: { host, path: "/root", password: "" },
    enabled: 1,
    isDefault: 0,
    sortOrder: 99,
  });

  for (const [filePath, fixture] of Object.entries(fixtureByName)) {
    const size = fs.statSync(path.join(FIXTURES, fixture)).size;
    await db.insert(fileIndex).values({
      driveId: DRIVE_ID,
      animeId: 1,
      path: filePath,
      name: path.basename(filePath),
      size,
      type: "file",
      deleted: 0,
      modified: FIXED_MODIFIED,
      firstSeenAt: FIXED_MODIFIED,
    });
  }

  const account = `probe_${Date.now()}`;
  await request.post("/v2/user/register").send({
    email: `${account}@t.com`,
    password: "ProbeTest1",
    name: account,
    inviteCode: "TESTCODE001",
  });
  const login = await request.post("/v2/user/login").send({
    account,
    password: "ProbeTest1",
  });
  token = login.body.data.token.value;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.delete(fileProbe).where(eq(fileProbe.driveId, DRIVE_ID));
  await db.delete(fileIndex).where(eq(fileIndex.driveId, DRIVE_ID));
  await db.delete(driveEndpoints).where(eq(driveEndpoints.driveId, DRIVE_ID));
  await db.delete(drives).where(eq(drives.id, DRIVE_ID));
});

function callMeta(filePath: string) {
  return request
    .get("/v2/anime/file/meta")
    .set("Authorization", token)
    .query({ drive: DRIVE_ID, path: filePath });
}

function count(filePath: string) {
  return requestCounts.get(filePath) ?? 0;
}

describe("GET /v2/anime/file/meta", () => {
  it("未登录应返回 401", async () => {
    const res = await request
      .get("/v2/anime/file/meta")
      .query({ drive: DRIVE_ID, path: "/fast.mp4" });
    expect(res.status).toBe(401);
  });

  it("存储节点不存在应返回 404", async () => {
    const res = await request
      .get("/v2/anime/file/meta")
      .set("Authorization", token)
      .query({ drive: "NOPE", path: "/fast.mp4" });
    expect(res.status).toBe(404);
  });

  it("应返回真实编码信息，并写入全站缓存", async () => {
    const res = await callMeta("/fast.mp4");

    expect(res.status).toBe(200);
    expect(res.body.data.container).toBe("mp4");
    expect(res.body.data.video).toMatchObject({
      codec: "avc",
      codecString: "avc1.64001e",
      bitDepth: 8,
    });
    expect(res.body.data.audio[0]).toMatchObject({ codec: "aac", codecString: "mp4a.40.2" });
    expect(res.body.data.status).toBe("ok");
    expect(count("/fast.mp4")).toBe(1);

    const cached = await callMeta("/fast.mp4");
    expect(cached.status).toBe(200);
    expect(cached.body.data.video.codecString).toBe("avc1.64001e");
    expect(count("/fast.mp4")).toBe(1);
  });

  it("并发请求应合并为一次探测（singleflight）", async () => {
    const [first, second] = await Promise.all([
      callMeta("/nonfast.mp4"),
      callMeta("/nonfast.mp4"),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.data.video.codecString).toBe("avc1.64001e");
    expect(count("/nonfast.mp4")).toBe(2);
  });

  it("force 刷新应绕过正常缓存重新请求上游", async () => {
    const before = count("/fast.mp4");
    const meta = await getFileProbeMeta(DRIVE_ID, "/fast.mp4", { force: true });

    expect(meta.status).toBe("ok");
    expect(count("/fast.mp4")).toBeGreaterThan(before);
  });

  it("文件 size/modified 变化后应重新探测", async () => {
    await callMeta("/hi10p.mkv");
    const initial = count("/hi10p.mkv");
    expect(initial).toBe(1);

    await db
      .update(fileIndex)
      .set({ modified: new Date("2026-02-02T00:00:00.000Z") })
      .where(and(eq(fileIndex.driveId, DRIVE_ID), eq(fileIndex.path, "/hi10p.mkv")));

    const res = await callMeta("/hi10p.mkv");
    expect(res.status).toBe(200);
    expect(res.body.data.video.bitDepth).toBe(10);
    expect(count("/hi10p.mkv")).toBe(initial + 1);
  });

  it("上游返回 200 全量时应返回 unsupported", async () => {
    serverMode = "full";
    const res = await callMeta("/full.mp4");
    serverMode = "range";

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("unsupported");
    expect(res.body.data.error).toContain("Range");
  });

  it("失败结果应做 10 分钟负缓存，不重复请求上游", async () => {
    serverMode = "error";
    const first = await callMeta("/fail.mp4");
    serverMode = "range";

    expect(first.status).toBe(200);
    expect(first.body.data.status).toBe("failed");
    expect(count("/fail.mp4")).toBe(2);

    const second = await callMeta("/fail.mp4");
    expect(second.status).toBe(200);
    expect(second.body.data.status).toBe("failed");
    expect(count("/fail.mp4")).toBe(2);
  });

  it("force 刷新应绕过失败负缓存", async () => {
    serverMode = "error";
    const before = count("/fail.mp4");
    const meta = await getFileProbeMeta(DRIVE_ID, "/fail.mp4", { force: true });
    serverMode = "range";

    expect(meta.status).toBe("failed");
    expect(count("/fail.mp4")).toBeGreaterThan(before);
  });

  it("AC3 默认音轨应出现在元数据中", async () => {
    const res = await callMeta("/ac3.mkv");
    expect(res.status).toBe(200);
    expect(res.body.data.audio[0]).toMatchObject({ codec: "ac3", codecString: "ac-3" });
  });

  it("非视频文件应在入口拦截且不写入 file_probe", async () => {
    const res = await callMeta("/subs.ass");

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("unsupported");
    expect(res.body.data.error).toContain("非视频");
    expect(count("/subs.ass")).toBe(0);

    const rows = await db
      .select({ id: fileProbe.id })
      .from(fileProbe)
      .where(and(eq(fileProbe.driveId, DRIVE_ID), eq(fileProbe.path, "/subs.ass")));
    expect(rows).toHaveLength(0);
  });

  it("引擎升级后旧 ok 记录继续命中缓存，不重复探测", async () => {
    const size = fs.statSync(path.join(FIXTURES, "avc-aac-faststart.mp4")).size;
    await db.insert(fileProbe).values({
      driveId: DRIVE_ID,
      path: "/old-ok.mp4",
      size,
      modified: FIXED_MODIFIED.toISOString(),
      container: "mp4",
      durationMs: 24000,
      video: {
        codec: "avc",
        codecString: "avc1.6e000c",
        profile: "High 10",
        bitDepth: 10,
        width: 1920,
        height: 1080,
      },
      audio: [],
      subtitles: [],
      status: "ok",
      engine: "mediabunny",
      engineVersion: "1.66.7",
      error: null,
      probedAt: new Date(),
    });

    const res = await callMeta("/old-ok.mp4");

    expect(res.status).toBe(200);
    expect(res.body.data.video.codecString).toBe("avc1.6e000c");
    expect(res.body.data.video.bitDepth).toBe(10);
    expect(count("/old-ok.mp4")).toBe(0);
  });

  it("引擎升级后旧 failed 记录应自动重探并恢复为 ok", async () => {
    const size = fs.statSync(path.join(FIXTURES, "avc-aac-faststart.mp4")).size;
    await db.insert(fileProbe).values({
      driveId: DRIVE_ID,
      path: "/old-broken.mp4",
      size,
      modified: FIXED_MODIFIED.toISOString(),
      container: null,
      durationMs: null,
      video: null,
      audio: [],
      subtitles: [],
      status: "failed",
      engine: "mediabunny",
      engineVersion: "1.66.7",
      error: "探测所需数据超过 4MB 上限",
      probedAt: new Date(),
    });

    const res = await callMeta("/old-broken.mp4");

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.video.codecString).toBe("avc1.64001e");
    expect(count("/old-broken.mp4")).toBe(1);

    const [row] = await db
      .select({ engineVersion: fileProbe.engineVersion, status: fileProbe.status })
      .from(fileProbe)
      .where(and(eq(fileProbe.driveId, DRIVE_ID), eq(fileProbe.path, "/old-broken.mp4")));
    expect(row).toMatchObject({ engineVersion: PROBE_ENGINE_VERSION, status: "ok" });
  });

  it("引擎升级后旧 partial 记录应自动重探并恢复为 ok", async () => {
    const size = fs.statSync(path.join(FIXTURES, "hi10p-aac.mkv")).size;
    await db.insert(fileProbe).values({
      driveId: DRIVE_ID,
      path: "/old-partial.mkv",
      size,
      modified: FIXED_MODIFIED.toISOString(),
      container: "mkv",
      durationMs: null,
      video: {
        codec: "avc",
        codecString: "",
        profile: null,
        bitDepth: null,
        width: null,
        height: null,
      },
      audio: [],
      subtitles: [],
      status: "partial",
      engine: "mediabunny",
      engineVersion: "1.66.7",
      error: null,
      probedAt: new Date(),
    });

    const res = await callMeta("/old-partial.mkv");

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.video.codecString).toBeTruthy();
    expect(res.body.data.video.bitDepth).toBe(10);
    expect(count("/old-partial.mkv")).toBe(1);
  });
});
