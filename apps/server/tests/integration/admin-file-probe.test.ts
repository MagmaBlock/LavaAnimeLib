import { afterAll, beforeAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { eq } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { drives } from "../../common/database/schema/drive.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { fileProbe } from "../../common/database/schema/file-probe.js";
import { updateUserData } from "../../services/v2/user/profile.js";
import {
  DEFAULT_FILE_PROBE_SETTINGS,
  invalidateFileProbeSettingsCache,
  updateFileProbeSettings,
} from "../../services/v2/anime/file-probe-settings.js";

const request = supertest(app);
const DRIVE_ID = "ADMPRB";
const TS = Date.now();

let adminToken: string;
let plainToken: string;

const modified = new Date("2026-01-02T03:04:05.000Z");

beforeAll(async () => {
  await updateFileProbeSettings(DEFAULT_FILE_PROBE_SETTINGS);
  await db.delete(fileProbe).where(eq(fileProbe.driveId, DRIVE_ID));
  await db.delete(fileIndex).where(eq(fileIndex.driveId, DRIVE_ID));
  await db.delete(drives).where(eq(drives.id, DRIVE_ID));

  await db.insert(drives).values({
    id: DRIVE_ID,
    name: "后台探针节点",
    description: "",
    type: "alist",
    config: { host: "http://127.0.0.1:1", path: "/root", password: "" },
    enabled: 1,
    isDefault: 0,
    sortOrder: 99,
  });

  const inserted = await db
    .insert(fileIndex)
    .values([
      {
        driveId: DRIVE_ID,
        path: "/anime/第一话.mkv",
        name: "第一话.mkv",
        size: 1000,
        type: "file",
        deleted: 0,
        modified,
        firstSeenAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        driveId: DRIVE_ID,
        path: "/anime/第二话.mkv",
        name: "第二话.mkv",
        size: 2000,
        type: "file",
        deleted: 0,
        modified,
        firstSeenAt: new Date("2026-01-02T00:00:00.000Z"),
      },
      {
        driveId: DRIVE_ID,
        path: "/anime/说明.txt",
        name: "说明.txt",
        size: 10,
        type: "file",
        deleted: 0,
        modified,
      },
      {
        driveId: DRIVE_ID,
        path: "/anime/删除.mkv",
        name: "删除.mkv",
        size: 3000,
        type: "file",
        deleted: 1,
        modified,
      },
    ])
    .$returningId();

  const probedIndexId = inserted[0]?.id;
  expect(probedIndexId).toBeTypeOf("number");

  await db.insert(fileProbe).values({
    driveId: DRIVE_ID,
    path: "/anime/第一话.mkv",
    size: 1000,
    modified: modified.toISOString(),
    container: "mkv",
    durationMs: 1_440_000,
    video: {
      codec: "avc",
      codecString: "avc1.64001e",
      profile: "High",
      bitDepth: 8,
      width: 1920,
      height: 1080,
    },
    audio: [
      {
        codec: "aac",
        codecString: "mp4a.40.2",
        channels: 2,
        language: "jpn",
        default: true,
      },
    ],
    subtitles: [{ language: "chi", title: "简体", default: true }],
    status: "ok",
    engine: "mediabunny",
    engineVersion: "1.66.7",
    error: null,
    probedAt: modified,
  });

  const plainCode = `PRB_PLAIN_${TS}`;
  const adminCode = `PRB_ADMIN_${TS}`;
  const { inviteCode } = await import("../../common/database/schema/invite-code.js");
  await db.insert(inviteCode).values([
    { code: plainCode, code_creator: 1, expiration_time: null },
    { code: adminCode, code_creator: 1, expiration_time: null },
  ]);

  await request.post("/v2/user/register").send({
    email: `prb_plain_${TS}@t.com`,
    password: "PlainTest11",
    name: `prb_plain_${TS}`,
    inviteCode: plainCode,
  });
  const plainLogin = await request.post("/v2/user/login").send({
    account: `prb_plain_${TS}`,
    password: "PlainTest11",
  });
  plainToken = plainLogin.body.data.token.value;

  await request.post("/v2/user/register").send({
    email: `prb_admin_${TS}@t.com`,
    password: "PrbAdmin11",
    name: `prb_admin_${TS}`,
    inviteCode: adminCode,
  });
  const adminLogin = await request.post("/v2/user/login").send({
    account: `prb_admin_${TS}`,
    password: "PrbAdmin11",
  });
  adminToken = adminLogin.body.data.token.value;
  await updateUserData({ permission: { admin: true } }, adminLogin.body.data.user.id);
});

afterAll(async () => {
  await updateFileProbeSettings(DEFAULT_FILE_PROBE_SETTINGS);
  invalidateFileProbeSettingsCache();
  await db.delete(fileProbe).where(eq(fileProbe.driveId, DRIVE_ID));
  await db.delete(fileIndex).where(eq(fileIndex.driveId, DRIVE_ID));
  await db.delete(drives).where(eq(drives.id, DRIVE_ID));
});

function list(query: Record<string, unknown>) {
  return request
    .get("/v2/admin/file-probe/list")
    .set("Authorization", adminToken)
    .query(query);
}

describe("权限", () => {
  it("未登录与普通用户不能访问编码探测后台", async () => {
    for (const path of [
      "/v2/admin/file-probe/summary",
      "/v2/admin/file-probe/list",
      "/v2/admin/file-probe/settings",
    ]) {
      const guest = await request.get(path);
      expect(guest.status).toBe(403);

      const plain = await request.get(path).set("Authorization", plainToken);
      expect(plain.status).toBe(403);
    }

    const guestRefresh = await request.post("/v2/admin/file-probe/refresh").send({
      scope: "unprobed",
      limit: 1,
    });
    expect(guestRefresh.status).toBe(403);
  });
});

describe("GET /v2/admin/file-probe/summary", () => {
  it("返回有效视频统计、编码分布与滴灌状态", async () => {
    const res = await request
      .get("/v2/admin/file-probe/summary")
      .set("Authorization", adminToken);

    expect(res.status).toBe(200);
    expect(res.body.data.totalVideos).toBeGreaterThanOrEqual(2);
    expect(res.body.data.statusCounts.ok).toBeGreaterThanOrEqual(1);
    expect(res.body.data.statusCounts.unprobed).toBeGreaterThanOrEqual(1);
    expect(res.body.data.videoCodecs).toEqual(
      expect.arrayContaining([expect.objectContaining({ codec: "avc" })]),
    );
    expect(res.body.data.drip).toMatchObject({
      enabled: expect.any(Boolean),
      intervalMinutes: expect.any(Number),
      batchSize: expect.any(Number),
      running: false,
    });
  });
});

describe("GET /v2/admin/file-probe/list", () => {
  it("只返回有效视频，并带状态与摘要", async () => {
    const res = await list({ driveId: DRIVE_ID, page: 1, pageSize: 20 });

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    const byPath = new Map(
      res.body.data.items.map((item: { path: string }) => [item.path, item]),
    );
    expect(byPath.has("/anime/说明.txt")).toBe(false);
    expect(byPath.has("/anime/删除.mkv")).toBe(false);

    expect(byPath.get("/anime/第一话.mkv")).toMatchObject({
      driveName: "后台探针节点",
      status: "ok",
      videoSummary: "H.264 8bit",
      audioSummary: "AAC 2ch",
      subtitleSummary: "1 条",
    });
    expect(byPath.get("/anime/第二话.mkv")).toMatchObject({
      status: "unprobed",
      videoSummary: null,
      probedAt: null,
    });
  });

  it("支持未探测筛选、搜索与分页", async () => {
    const unprobed = await list({
      driveId: DRIVE_ID,
      status: "unprobed",
      page: 1,
      pageSize: 20,
    });
    expect(unprobed.body.data.total).toBe(1);
    expect(unprobed.body.data.items[0].path).toBe("/anime/第二话.mkv");

    const searched = await list({
      driveId: DRIVE_ID,
      search: "第二",
      page: 1,
      pageSize: 20,
    });
    expect(searched.body.data.total).toBe(1);

    const paged = await list({ driveId: DRIVE_ID, page: 2, pageSize: 1 });
    expect(paged.body.data.total).toBe(2);
    expect(paged.body.data.items).toHaveLength(1);
  });

  it("非法分页参数返回 400", async () => {
    const res = await list({ driveId: DRIVE_ID, pageSize: 999 });
    expect(res.status).toBe(400);
  });
});

describe("POST /v2/admin/file-probe/refresh", () => {
  it("非索引文件返回 404", async () => {
    const missing = await request
      .post("/v2/admin/file-probe/refresh")
      .set("Authorization", adminToken)
      .send({ driveId: DRIVE_ID, path: "/anime/不存在.mkv" });
    expect(missing.status).toBe(404);

    const nonVideo = await request
      .post("/v2/admin/file-probe/refresh")
      .set("Authorization", adminToken)
      .send({ driveId: DRIVE_ID, path: "/anime/说明.txt" });
    expect(nonVideo.status).toBe(404);
  });

  it("批量参数必须合法且 limit 不超过 50", async () => {
    for (const body of [
      { scope: "unprobed", limit: 51 },
      { scope: "unprobed", limit: 0 },
      { scope: "nope" },
    ]) {
      const res = await request
        .post("/v2/admin/file-probe/refresh")
        .set("Authorization", adminToken)
        .send(body);
      expect(res.status).toBe(400);
    }
  });
});

describe("GET/POST /v2/admin/file-probe/settings", () => {
  it("读取默认值，保存后回显，非法区间返回 400", async () => {
    const initial = await request
      .get("/v2/admin/file-probe/settings")
      .set("Authorization", adminToken);
    expect(initial.status).toBe(200);
    expect(initial.body.data).toEqual(DEFAULT_FILE_PROBE_SETTINGS);

    const invalid = await request
      .post("/v2/admin/file-probe/settings")
      .set("Authorization", adminToken)
      .send({ dripIntervalMinutes: 5 });
    expect(invalid.status).toBe(400);

    const saved = await request
      .post("/v2/admin/file-probe/settings")
      .set("Authorization", adminToken)
      .send({
        autoProbeOnSync: false,
        dripEnabled: false,
        dripIntervalMinutes: 120,
        dripBatchSize: 8,
      });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual({
      autoProbeOnSync: false,
      dripEnabled: false,
      dripIntervalMinutes: 120,
      dripBatchSize: 8,
    });

    const reread = await request
      .get("/v2/admin/file-probe/settings")
      .set("Authorization", adminToken);
    expect(reread.body.data).toEqual(saved.body.data);
  });
});
