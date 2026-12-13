import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { presenceSnapshot } from "../../common/database/schema/presence-snapshot.js";
import { settings } from "../../common/database/schema/settings.js";
import {
  PRESENCE_ALL_TIME_PEAK_KEY,
  PRESENCE_SNAPSHOT_RETENTION_DAYS,
  cleanupOldSnapshots,
  currentPresencePoint,
  getPresenceHistory,
  getPresencePeaks,
  recordPresenceSnapshot,
  updateAllTimePeak,
} from "../../services/v2/presence/history.js";
import {
  resetPresenceForTest,
  touchPresence,
} from "../../services/v2/presence/store.js";

interface PointInput {
  total: number;
  users?: number;
  guests?: number;
  playing?: number;
  animes?: number;
}

async function insertPoint(recordedAt: Date, input: PointInput): Promise<void> {
  await db.insert(presenceSnapshot).values({
    recorded_at: recordedAt,
    total_online: input.total,
    logged_in_users: input.users ?? input.total,
    guests: input.guests ?? 0,
    playing_users: input.playing ?? 0,
    active_animes: input.animes ?? 0,
  });
}

function touchUser(userID: number, sessionId: string, playing = false): void {
  touchPresence({
    sessionId,
    deviceId: `device-${sessionId}`,
    userID,
    ip: "127.0.0.1",
    page: { path: "/anime/1", animeId: 1, episode: "1" },
    playback: playing
      ? {
          animeId: 1,
          episode: "1",
          fileName: "ep01.mkv",
          currentTime: 30,
          duration: 100,
          playing: true,
        }
      : null,
  });
}

function touchGuest(sessionId: string): void {
  touchPresence({
    sessionId,
    deviceId: `device-${sessionId}`,
    userID: null,
    ip: "10.0.0.1",
    page: { path: "/", animeId: null, episode: null },
    playback: null,
  });
}

async function clearHistory(): Promise<void> {
  await db.delete(presenceSnapshot);
  await db.delete(settings).where(eq(settings.key, PRESENCE_ALL_TIME_PEAK_KEY));
}

beforeEach(async () => {
  resetPresenceForTest();
  await clearHistory();
});

afterAll(async () => {
  await clearHistory();
});

describe("presence_snapshot 迁移", () => {
  it("表与 recorded_at 索引已由迁移创建", async () => {
    const [tables] = await db.execute(sql`SHOW TABLES LIKE 'presence_snapshot'`);
    expect((tables as unknown[]).length).toBe(1);

    const [indexes] = await db.execute(
      sql`SHOW INDEX FROM presence_snapshot WHERE Key_name = 'idx_presence_snapshot_recorded'`
    );
    expect((indexes as unknown[]).length).toBeGreaterThan(0);
  });
});

describe("currentPresencePoint", () => {
  it("汇总内存中的登录用户与游客", () => {
    touchUser(1, "session-user-aaaaaaaa", true);
    touchGuest("session-guest-bbbbbbb");

    const point = currentPresencePoint();

    expect(point.total).toBe(2);
    expect(point.users).toBe(1);
    expect(point.guests).toBe(1);
    expect(point.playing).toBe(1);
    expect(point.animes).toBe(1);
  });
});

describe("recordPresenceSnapshot", () => {
  it("写入快照并刷新历史峰值", async () => {
    touchUser(1, "session-user-aaaaaaaa", true);
    touchGuest("session-guest-bbbbbbb");

    const now = new Date();
    const { point, peakUpdated } = await recordPresenceSnapshot(now);

    expect(peakUpdated).toBe(true);
    expect(point.total).toBe(2);

    const rows = await db.select().from(presenceSnapshot);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      total_online: 2,
      logged_in_users: 1,
      guests: 1,
      playing_users: 1,
      active_animes: 1,
    });

    const peakRows = await db
      .select()
      .from(settings)
      .where(eq(settings.key, PRESENCE_ALL_TIME_PEAK_KEY));
    expect(peakRows).toHaveLength(1);
    expect(JSON.parse(peakRows[0].value ?? "{}").total).toBe(2);
  });

  it("人数下降时不会调低历史峰值", async () => {
    await updateAllTimePeak({
      recordedAt: new Date().toISOString(),
      total: 50,
      users: 40,
      guests: 10,
      playing: 20,
      animes: 5,
    });

    touchUser(1, "session-user-aaaaaaaa");
    const { peakUpdated } = await recordPresenceSnapshot();

    expect(peakUpdated).toBe(false);

    const peakRows = await db
      .select()
      .from(settings)
      .where(eq(settings.key, PRESENCE_ALL_TIME_PEAK_KEY));
    expect(JSON.parse(peakRows[0].value ?? "{}").total).toBe(50);
  });
});

describe("cleanupOldSnapshots", () => {
  it("只删除超过保留期的快照", async () => {
    const now = new Date();
    const old = new Date(now.getTime() - (PRESENCE_SNAPSHOT_RETENTION_DAYS + 1) * 24 * 3600_000);
    const recent = new Date(now.getTime() - 3600_000);

    await insertPoint(old, { total: 1 });
    await insertPoint(recent, { total: 2 });

    expect(await cleanupOldSnapshots(now)).toBe(1);

    const rows = await db.select().from(presenceSnapshot);
    expect(rows).toHaveLength(1);
    expect(rows[0].total_online).toBe(2);
  });
});

describe("getPresenceHistory", () => {
  it("返回时间升序的点、24h 峰值与历史峰值，并在末尾补当前实时点", async () => {
    const now = new Date();
    await insertPoint(new Date(now.getTime() - 3 * 3600_000), { total: 10, playing: 2 });
    await insertPoint(new Date(now.getTime() - 2 * 3600_000), { total: 30, playing: 8 });
    await insertPoint(new Date(now.getTime() - 1 * 3600_000), { total: 20, playing: 5 });

    touchUser(1, "session-user-aaaaaaaa", true);
    touchGuest("session-guest-bbbbbbb");

    const history = await getPresenceHistory(24, now);

    expect(history.points).toHaveLength(4);
    expect(history.points.map((point) => point.total)).toEqual([10, 30, 20, 2]);
    expect(history.points[3].recordedAt).toBe(now.toISOString());
    expect(history.peak24h).toMatchObject({ total: 30, playing: 8 });
    expect(history.allTimePeak).toMatchObject({ total: 30 });
  });

  it("只返回指定小时数内的点", async () => {
    const now = new Date();
    await insertPoint(new Date(now.getTime() - 3 * 3600_000), { total: 10 });
    await insertPoint(new Date(now.getTime() - 30 * 60_000), { total: 20 });

    const history = await getPresenceHistory(1, now);

    expect(history.points.map((point) => point.total)).toEqual([20, 0]);
    expect(history.peak24h?.total).toBe(20);
  });

  it("距上次采样不足 1 分钟时用实时点替换而不是追加", async () => {
    const now = new Date();
    await insertPoint(new Date(now.getTime() - 10_000), { total: 9 });

    touchGuest("session-guest-bbbbbbb");
    const history = await getPresenceHistory(24, now);

    expect(history.points).toHaveLength(1);
    expect(history.points[0]).toMatchObject({ total: 1, recordedAt: now.toISOString() });
  });

  it("没有任何快照时也能返回实时点", async () => {
    const now = new Date();
    const history = await getPresenceHistory(24, now);

    expect(history.points).toHaveLength(1);
    expect(history.points[0].total).toBe(0);
    expect(history.peak24h?.total).toBe(0);
    expect(history.allTimePeak).toBeNull();
  });

  it("settings 里的历史峰值优先于快照最大值", async () => {
    await updateAllTimePeak({
      recordedAt: "2026-01-02T03:04:05.000Z",
      total: 99,
      users: 80,
      guests: 19,
      playing: 40,
      animes: 9,
    });

    const history = await getPresenceHistory(24, new Date());

    expect(history.allTimePeak).toMatchObject({
      total: 99,
      recordedAt: "2026-01-02T03:04:05.000Z",
    });
  });
});

describe("getPresencePeaks", () => {
  it("取近 24 小时最大值，并读取历史峰值", async () => {
    const now = new Date();
    await insertPoint(new Date(now.getTime() - 2 * 3600_000), { total: 12 });
    await insertPoint(new Date(now.getTime() - 3600_000), { total: 18 });

    await updateAllTimePeak({
      recordedAt: new Date(now.getTime() - 48 * 3600_000).toISOString(),
      total: 60,
      users: 50,
      guests: 10,
      playing: 25,
      animes: 6,
    });

    const peaks = await getPresencePeaks(now);

    expect(peaks.peak24h?.total).toBe(18);
    expect(peaks.allTimePeak?.total).toBe(60);
  });
});
