import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import { inArray } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { updateUserData } from "../../services/v2/user/profile.js";

const request = supertest(app);
const TS = Date.now();

const adminEmail = `presence_admin_${TS}@t.com`;
const userEmail = `presence_user_${TS}@t.com`;
const secondEmail = `presence_second_${TS}@t.com`;
const adminCode = `PRESENCE_ADMIN_${TS}`;
const userCode = `PRESENCE_USER_${TS}`;
const secondCode = `PRESENCE_SECOND_${TS}`;

let adminToken: string;
let userToken: string;
let secondToken: string;
let adminID: number;
let userID: number;

async function registerAndLogin(
  email: string,
  name: string,
  password: string,
  code: string
): Promise<{ token: string; id: number }> {
  await request.post("/v2/user/register").send({ email, password, name, inviteCode: code });
  const login = await request.post("/v2/user/login").send({ account: name, password });
  return { token: login.body.data.token.value, id: login.body.data.user.id };
}

beforeAll(async () => {
  await db.insert(inviteCode).values([
    { code: adminCode, code_creator: 1, expiration_time: null },
    { code: userCode, code_creator: 1, expiration_time: null },
    { code: secondCode, code_creator: 1, expiration_time: null },
  ]);

  const admin = await registerAndLogin(adminEmail, `presence_admin_${TS}`, "Presence11", adminCode);
  adminToken = admin.token;
  adminID = admin.id;
  await updateUserData({ permission: { admin: true } }, adminID);

  const user = await registerAndLogin(userEmail, `presence_user_${TS}`, "Presence11", userCode);
  userToken = user.token;
  userID = user.id;

  const second = await registerAndLogin(
    secondEmail,
    `presence_second_${TS}`,
    "Presence11",
    secondCode
  );
  secondToken = second.token;
});

afterAll(async () => {
  await db.delete(inviteCode).where(inArray(inviteCode.code, [adminCode, userCode, secondCode]));
});

function heartbeatBody(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: "integration-session-0001",
    deviceId: "integration-device-0001",
    page: { path: "/", animeId: null, episode: null },
    playback: null,
    ...overrides,
  };
}

describe("POST /v2/presence/heartbeat", () => {
  it("未登录也能心跳，并计入游客数", async () => {
    const res = await request.post("/v2/presence/heartbeat").send(
      heartbeatBody({ sessionId: "guest-session-000001", deviceId: "guest-device-000001" })
    );

    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);

    const summary = await request
      .get("/v2/admin/presence/summary")
      .set("Authorization", adminToken);

    expect(summary.status).toBe(200);
    expect(summary.body.data.guests).toBe(1);
    expect(summary.body.data.users).toBe(0);
    expect(summary.body.data.total).toBe(1);
  });

  it("登录用户心跳后出现在名单里，并带番剧标题与封面", async () => {
    await request
      .post("/v2/presence/heartbeat")
      .set("Authorization", userToken)
      .send(
        heartbeatBody({
          sessionId: "user-session-000001",
          deviceId: "user-device-000001",
          page: { path: "/anime/1", animeId: 1, episode: "5" },
          playback: {
            animeId: 1,
            episode: "5",
            fileName: "ep05.mkv",
            currentTime: 120,
            duration: 1440,
            playing: true,
          },
        })
      )
      .expect(200);

    const res = await request
      .get("/v2/admin/presence/users")
      .set("Authorization", adminToken);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);

    const item = res.body.data.items[0];
    expect(item).toMatchObject({
      userId: userID,
      status: "playing",
      sessionCount: 1,
      deviceCount: 1,
      pageLabel: "番剧详情",
      playback: {
        animeId: 1,
        title: "测试番剧A",
        poster: "https://example.com/poster_a.jpg",
        episode: "5",
        currentTime: 120,
        duration: 1440,
        playing: true,
      },
    });
    expect(typeof item.name).toBe("string");
    expect(item.name.length).toBeGreaterThan(0);
  });

  it("同一用户多标签页聚合为一行，并记录设备数", async () => {
    await request
      .post("/v2/presence/heartbeat")
      .set("Authorization", userToken)
      .send(
        heartbeatBody({
          sessionId: "user-session-000001",
          deviceId: "user-device-000001",
          page: { path: "/anime/1", animeId: 1, episode: "5" },
          playback: {
            animeId: 1,
            episode: "5",
            fileName: "ep05.mkv",
            currentTime: 120,
            duration: 1440,
            playing: true,
          },
        })
      )
      .expect(200);

    await request
      .post("/v2/presence/heartbeat")
      .set("Authorization", userToken)
      .send(
        heartbeatBody({
          sessionId: "user-session-000002",
          deviceId: "user-device-000002",
          page: { path: "/anime-index", animeId: null, episode: null },
        })
      )
      .expect(200);

    const res = await request
      .get("/v2/admin/presence/users")
      .set("Authorization", adminToken);

    expect(res.body.data.total).toBe(1);
    expect(res.body.data.items[0]).toMatchObject({
      userId: userID,
      sessionCount: 2,
      deviceCount: 2,
      status: "playing",
    });
  });

  it("响应中不包含邮箱、密码、token、IP 等敏感字段", async () => {
    await request
      .post("/v2/presence/heartbeat")
      .set("Authorization", userToken)
      .send(heartbeatBody({ sessionId: "user-session-000003", deviceId: "user-device-000003" }));

    const res = await request
      .get("/v2/admin/presence/users")
      .set("Authorization", adminToken);

    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(userEmail);
    expect(raw).not.toContain("password");
    expect(raw).not.toContain("Presence11");
    expect(raw).not.toContain("127.0.0.1");
    expect(res.body.data.items[0]).not.toHaveProperty("email");
    expect(res.body.data.items[0]).not.toHaveProperty("ip");
  });

  it("非法参数返回 400", async () => {
    const shortId = await request
      .post("/v2/presence/heartbeat")
      .send(heartbeatBody({ sessionId: "short" }));
    expect(shortId.status).toBe(400);

    const badTime = await request.post("/v2/presence/heartbeat").send(
      heartbeatBody({
        playback: {
          animeId: 1,
          currentTime: 200,
          duration: 100,
          playing: true,
        },
      })
    );
    expect(badTime.status).toBe(400);

    const badAnime = await request.post("/v2/presence/heartbeat").send(
      heartbeatBody({
        playback: { animeId: 0, playing: true },
      })
    );
    expect(badAnime.status).toBe(400);
  });
});

describe("POST /v2/presence/leave", () => {
  it("不能删除其他登录用户的会话", async () => {
    await request
      .post("/v2/presence/heartbeat")
      .set("Authorization", userToken)
      .send(heartbeatBody({ sessionId: "leave-session-000001", deviceId: "leave-device-000001" }));

    await request
      .post("/v2/presence/leave")
      .set("Authorization", secondToken)
      .send({ sessionId: "leave-session-000001" })
      .expect(200);

    let res = await request
      .get("/v2/admin/presence/users")
      .set("Authorization", adminToken);
    expect(res.body.data.total).toBe(1);

    await request
      .post("/v2/presence/leave")
      .set("Authorization", userToken)
      .send({ sessionId: "leave-session-000001" })
      .expect(200);

    res = await request.get("/v2/admin/presence/users").set("Authorization", adminToken);
    expect(res.body.data.total).toBe(0);
  });

  it("游客可以凭 sessionId 主动下线", async () => {
    await request
      .post("/v2/presence/heartbeat")
      .send(heartbeatBody({ sessionId: "guest-leave-000001", deviceId: "guest-leave-device-1" }));

    await request
      .post("/v2/presence/leave")
      .send({ sessionId: "guest-leave-000001" })
      .expect(200);

    const summary = await request
      .get("/v2/admin/presence/summary")
      .set("Authorization", adminToken);
    expect(summary.body.data.guests).toBe(0);
  });
});

describe("管理员在线接口权限", () => {
  it("普通用户访问返回 403", async () => {
    for (const path of [
      "/v2/admin/presence/summary",
      "/v2/admin/presence/users",
      "/v2/admin/presence/history",
    ]) {
      const res = await request.get(path).set("Authorization", userToken);
      expect(res.status).toBe(403);
    }
  });

  it("未登录访问返回 403", async () => {
    const res = await request.get("/v2/admin/presence/summary");
    expect(res.status).toBe(403);
  });

  it("概览包含 24h 峰值与历史峰值字段", async () => {
    const res = await request
      .get("/v2/admin/presence/summary")
      .set("Authorization", adminToken);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("peak24h");
    expect(res.body.data).toHaveProperty("allTimePeak");
    expect(res.body.data.ttlSeconds).toBe(75);
  });

  it("24 小时趋势至少包含当前实时点", async () => {
    const res = await request
      .get("/v2/admin/presence/history?hours=24")
      .set("Authorization", adminToken);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.points)).toBe(true);
    expect(res.body.data.points.length).toBeGreaterThanOrEqual(1);

    const last = res.body.data.points[res.body.data.points.length - 1];
    expect(last).toMatchObject({
      total: 0,
      users: 0,
      guests: 0,
      playing: 0,
      animes: 0,
    });
    expect(typeof last.recordedAt).toBe("string");
  });

  it("hours 参数越界返回 400", async () => {
    const res = await request
      .get("/v2/admin/presence/history?hours=9999")
      .set("Authorization", adminToken);
    expect(res.status).toBe(400);
  });
});
