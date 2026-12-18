import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import supertest from "supertest";
import { eq, inArray } from "drizzle-orm";

const { mockGetBangumiCalendar, mockCreateDriver } = vi.hoisted(() => ({
  mockGetBangumiCalendar: vi.fn(),
  mockCreateDriver: vi.fn(() => {
    throw new Error("follow feed must not create filesystem drivers");
  }),
}));

vi.mock("../../services/v2/bangumi/api.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/v2/bangumi/api.js")>();
  return { ...actual, getBangumiCalendar: mockGetBangumiCalendar };
});

vi.mock("../../common/filesystem/factory.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../common/filesystem/factory.js")>();
  return { ...actual, createDriver: mockCreateDriver };
});

import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { anime } from "../../common/database/schema/anime.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { follow } from "../../common/database/schema/follow.js";
import { user } from "../../common/database/schema/user.js";
import { viewHistory } from "../../common/database/schema/view-history.js";
import {
  beijingDateString,
  currentBeijingSeason,
  isoWeekdayOfDateString,
} from "../../common/tools/beijing-time.js";
import type { FollowFeedData } from "@lavaanime/shared";
import { invalidateAiringScheduleCache } from "../../services/v2/anime/airing-schedule.js";
import { invalidateSeasonEpisodeIndexCache } from "../../services/v2/anime/site-season-index.js";
import { resetBangumiCalendarCacheForTest } from "../../services/v2/bangumi/calendar.js";

const request = supertest(app);
const TS = Date.now();

const now = new Date();
const season = currentBeijingSeason(now);
const today = beijingDateString(now);
const todayWeekday = isoWeekdayOfDateString(today) ?? 1;
const old = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
const older = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

const USER_NAME = `ff_${TS}`;
const USER_EMAIL = `ff_${TS}@t.com`;
const EMPTY_USER_NAME = `ff_empty_${TS}`;
const EMPTY_USER_EMAIL = `ff_empty_${TS}@t.com`;

const NAME_A = `追番动态A${TS}`;
const NAME_B = `追番动态B跨季${TS}`;
const NAME_C = `追番动态C追平${TS}`;
const NAME_D = `追番动态D无资源${TS}`;
const NAME_E = `追番动态E今日待播${TS}`;
const NAME_F = `追番动态F想看${TS}`;
const NAME_G = `追番动态G看过${TS}`;

const BGM_E = 720_000_000 + (TS % 10_000_000);

const fileA1 = "[Sub] FollowFeedA - 01 [1080P].mp4";
const fileA2 = "[Sub] FollowFeedA - 02 [1080P].mp4";
const fileA3 = "[Sub] FollowFeedA - 03 [1080P].mp4";
const fileB1 = "[Sub] FollowFeedB - 01 [1080P].mp4";
const fileB2 = "[Sub] FollowFeedB - 02 [1080P].mp4";
const fileC1 = "[Sub] FollowFeedC - 01 [1080P].mp4";
const fileC2 = "[Sub] FollowFeedC - 02 [1080P].mp4";
const fileE1 = "[Sub] FollowFeedE - 01 [1080P].mp4";
const fileE2 = "[Sub] FollowFeedE - 02 [1080P].mp4";

let token = "";
let emptyUserToken = "";
let userID = 0;
let emptyUserID = 0;
let animeAId = 0;
let animeBId = 0;
let animeCId = 0;
let animeDId = 0;
let animeEId = 0;
let animeFId = 0;
let animeGId = 0;
const animeIds: number[] = [];
let createdPaths: string[] = [];
let fileRowsBefore: Array<Record<string, unknown>> = [];

function pathOf(animeName: string, relative: string): string {
  return `/${season.year}/${season.type}/${animeName}/${relative}`;
}

function buildCalendar() {
  return [
    {
      weekday: { id: todayWeekday, en: "Today" },
      items: [
        {
          id: BGM_E,
          name: `FollowFeedE ${TS}`,
          name_cn: `追番动态E今日待播${TS}`,
          images: {
            large: "https://example.com/cal_e.jpg",
            common: "https://example.com/cal_e.jpg",
          },
          rating: { score: 7.5, rank: 800 },
          air_date: today,
        },
      ],
    },
  ];
}

async function snapshotFileRows() {
  const rows = await db
    .select()
    .from(fileIndex)
    .where(inArray(fileIndex.path, createdPaths))
    .orderBy(fileIndex.id);
  return rows.map((row) => ({
    id: row.id,
    driveId: row.driveId,
    path: row.path,
    name: row.name,
    type: row.type,
    deleted: row.deleted,
    firstSeenAt: row.firstSeenAt?.toISOString() ?? null,
  }));
}

async function expectNoDriveScanOrFileWrite(): Promise<void> {
  expect(mockCreateDriver).not.toHaveBeenCalled();
  expect(await snapshotFileRows()).toEqual(fileRowsBefore);
}

async function getFeed(authToken?: string) {
  const req = request.get("/v2/anime/follow-feed/get");
  if (authToken) req.set("Authorization", authToken);
  return req;
}

async function registerAndLogin(
  name: string,
  email: string,
  inviteCode: string
): Promise<{ token: string; id: number }> {
  await request.post("/v2/user/register").send({
    email,
    password: "FollowFeed1",
    name,
    inviteCode,
  });
  const loginRes = await request.post("/v2/user/login").send({
    account: name,
    password: "FollowFeed1",
  });
  const authToken = loginRes.body.data.token.value as string;
  const rows = await db.select({ id: user.id }).from(user).where(eq(user.name, name));
  return { token: authToken, id: rows[0]!.id };
}

beforeEach(() => {
  resetBangumiCalendarCacheForTest();
  invalidateAiringScheduleCache();
  invalidateSeasonEpisodeIndexCache();
  mockCreateDriver.mockClear();
  mockGetBangumiCalendar.mockReset();
  mockGetBangumiCalendar.mockResolvedValue(buildCalendar());
});

afterAll(async () => {
  resetBangumiCalendarCacheForTest();
  invalidateAiringScheduleCache();
  invalidateSeasonEpisodeIndexCache();

  if (animeIds.length > 0) {
    await db.delete(viewHistory).where(inArray(viewHistory.animeID, animeIds));
    await db.delete(follow).where(inArray(follow.anime_id, animeIds));
    await db.delete(anime).where(inArray(anime.id, animeIds));
  }
  if (createdPaths.length > 0) {
    await db.delete(fileIndex).where(inArray(fileIndex.path, createdPaths));
  }
});

describe("GET /v2/anime/follow-feed/get", () => {
  it("测试数据准备", async () => {
    const mainUser = await registerAndLogin(USER_NAME, USER_EMAIL, "TESTCODE001");
    token = mainUser.token;
    userID = mainUser.id;
    const emptyUser = await registerAndLogin(
      EMPTY_USER_NAME,
      EMPTY_USER_EMAIL,
      "TESTCODE002"
    );
    emptyUserToken = emptyUser.token;
    emptyUserID = emptyUser.id;

    const insertedAnime = await db
      .insert(anime)
      .values([
        {
          year: season.year,
          type: season.type,
          name: NAME_A,
          title: `追番动态A${TS}`,
          bgmid: null,
          poster: "https://example.com/poster_a.jpg",
          deleted: 0,
        },
        {
          year: season.year,
          type: season.type,
          name: NAME_B,
          title: `追番动态B跨季${TS}`,
          bgmid: null,
          poster: "https://example.com/poster_b.jpg",
          deleted: 0,
          episode_start: 13,
        },
        {
          year: season.year,
          type: season.type,
          name: NAME_C,
          title: `追番动态C追平${TS}`,
          bgmid: null,
          poster: "https://example.com/poster_c.jpg",
          deleted: 0,
        },
        {
          year: season.year,
          type: season.type,
          name: NAME_D,
          title: `追番动态D无资源${TS}`,
          bgmid: null,
          poster: "https://example.com/poster_d.jpg",
          deleted: 0,
        },
        {
          year: season.year,
          type: season.type,
          name: NAME_E,
          title: `追番动态E今日待播${TS}`,
          bgmid: String(BGM_E),
          poster: null,
          deleted: 0,
        },
        {
          year: season.year,
          type: season.type,
          name: NAME_F,
          title: `追番动态F想看${TS}`,
          bgmid: null,
          poster: null,
          deleted: 0,
        },
        {
          year: season.year,
          type: season.type,
          name: NAME_G,
          title: `追番动态G看过${TS}`,
          bgmid: null,
          poster: null,
          deleted: 0,
        },
      ])
      .$returningId();
    [animeAId, animeBId, animeCId, animeDId, animeEId, animeFId, animeGId] =
      insertedAnime.map((row) => row.id);
    animeIds.push(animeAId, animeBId, animeCId, animeDId, animeEId, animeFId, animeGId);

    const fileRows = [
      { animeName: NAME_A, rel: "E01.mp4", fileName: fileA1, firstSeenAt: older },
      { animeName: NAME_A, rel: "E02.mp4", fileName: fileA2, firstSeenAt: old },
      { animeName: NAME_A, rel: "E03.mp4", fileName: fileA3, firstSeenAt: now },
      { animeName: NAME_B, rel: "E01.mp4", fileName: fileB1, firstSeenAt: old },
      { animeName: NAME_B, rel: "E02.mp4", fileName: fileB2, firstSeenAt: older },
      { animeName: NAME_C, rel: "E01.mp4", fileName: fileC1, firstSeenAt: old },
      { animeName: NAME_C, rel: "E02.mp4", fileName: fileC2, firstSeenAt: old },
      {
        animeName: NAME_C,
        rel: "v2/E02.mp4",
        fileName: fileC2,
        firstSeenAt: old,
      },
      {
        animeName: NAME_C,
        rel: "SP/01.mp4",
        fileName: "SP01.mp4",
        firstSeenAt: now,
      },
      { animeName: NAME_E, rel: "E01.mp4", fileName: fileE1, firstSeenAt: old },
      { animeName: NAME_E, rel: "E02.mp4", fileName: fileE2, firstSeenAt: older },
      { animeName: NAME_F, rel: "E01.mp4", fileName: fileE1, firstSeenAt: old },
      { animeName: NAME_G, rel: "E01.mp4", fileName: fileE1, firstSeenAt: old },
    ];
    createdPaths = fileRows.map((row) => pathOf(row.animeName, row.rel));
    await db.insert(fileIndex).values(
      fileRows.map((row) => ({
        driveId: "1A",
        path: pathOf(row.animeName, row.rel),
        name: row.fileName,
        size: 1024,
        type: "file",
        deleted: 0,
        firstSeenAt: row.firstSeenAt,
      }))
    );
    fileRowsBefore = await snapshotFileRows();

    await db.insert(follow).values([
      { user_id: userID, anime_id: animeAId, status: 1 },
      { user_id: userID, anime_id: animeBId, status: 1 },
      { user_id: userID, anime_id: animeCId, status: 1 },
      { user_id: userID, anime_id: animeDId, status: 1 },
      { user_id: userID, anime_id: animeEId, status: 1 },
      { user_id: userID, anime_id: animeFId, status: 0 },
      { user_id: userID, anime_id: animeGId, status: 2 },
    ]);

    const reportBase = {
      userID,
      userIP: "127.0.0.1",
      watchMethod: "web",
      useDrive: "1A",
    };
    await db.insert(viewHistory).values([
      // A: 第 1 集 90% 看完；第 2 集 30% 续播断点
      {
        ...reportBase,
        animeID: animeAId,
        fileName: null,
        episode: "1",
        currentTime: 900,
        totalTime: 1000,
        lastReportTime: new Date(now.getTime() - 60_000),
      },
      {
        ...reportBase,
        animeID: animeAId,
        fileName: null,
        episode: "2",
        currentTime: 300,
        totalTime: 1000,
        lastReportTime: new Date(now.getTime() - 10_000),
      },
      // B: 跨季番历史里是季内集号 1（fileName 也是 01），应归一化到绝对集 13
      {
        ...reportBase,
        animeID: animeBId,
        fileName: fileB1,
        episode: null,
        currentTime: 500,
        totalTime: 1000,
        lastReportTime: new Date(now.getTime() - 30_000),
      },
      // C: 第 1 集进度看完 + 第 2 集外部播放器无进度记录 -> 全部看完
      {
        ...reportBase,
        animeID: animeCId,
        fileName: null,
        episode: "1",
        currentTime: 920,
        totalTime: 1000,
        lastReportTime: new Date(now.getTime() - 50_000),
      },
      {
        ...reportBase,
        animeID: animeCId,
        fileName: null,
        episode: "2",
        currentTime: null,
        totalTime: null,
        watchMethod: "alist",
        lastReportTime: new Date(now.getTime() - 20_000),
      },
      // E: 两集都看完，但今天放送的下一集还没入库
      {
        ...reportBase,
        animeID: animeEId,
        fileName: null,
        episode: "2",
        currentTime: 900,
        totalTime: 1000,
        lastReportTime: new Date(now.getTime() - 40_000),
      },
    ]);
  });

  it("未登录返回 200 游客结构与零计数，不创建驱动", async () => {
    const res = await getFeed();
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    const data = res.body.data as FollowFeedData;
    expect(data).toMatchObject({
      authenticated: false,
      timezone: "Asia/Shanghai",
      today,
      items: [],
      counts: {
        continue: 0,
        new: 0,
        today: 0,
        caughtUp: 0,
        empty: 0,
        unread: 0,
        todayPending: 0,
      },
    });
    await expectNoDriveScanOrFileWrite();
  });

  it("已登录无任何在看追番返回 authenticated=true 空列表", async () => {
    const res = await getFeed(emptyUserToken);
    expect(res.status).toBe(200);
    const data = res.body.data as FollowFeedData;
    expect(data.authenticated).toBe(true);
    expect(data.items).toEqual([]);
    expect(data.counts.unread).toBe(0);
    expect(data.counts.todayPending).toBe(0);
    expect(emptyUserID).toBeGreaterThan(0);
    await expectNoDriveScanOrFileWrite();
  });

  it("只统计 status=1 在看：聚合续播断点、跨季归一化、外部记录看完与今日待播", async () => {
    const res = await getFeed(token);
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    const data = res.body.data as FollowFeedData;

    expect(data.authenticated).toBe(true);
    expect(data.today).toBe(today);
    // F(status=0 想看) 与 G(status=2 看过) 不纳入
    expect(data.items.map((item) => item.animeId)).not.toContain(animeFId);
    expect(data.items.map((item) => item.animeId)).not.toContain(animeGId);
    expect(data.items.map((item) => item.animeId)).toEqual([
      animeAId,
      animeBId,
      animeEId,
      animeCId,
      animeDId,
    ]);

    expect(data.counts).toEqual({
      continue: 2,
      new: 0,
      today: 1,
      caughtUp: 1,
      empty: 1,
      unread: 2,
      todayPending: 1,
    });

    const itemA = data.items.find((item) => item.animeId === animeAId)!;
    expect(itemA).toMatchObject({
      title: `追番动态A${TS}`,
      followStatus: 1,
      latestEpisode: "3",
      updatedToday: true,
      episodesCount: 3,
      watchedEpisode: "1",
      unwatchedCount: 2,
      state: "continue",
      action: "resume",
      targetEpisode: "2",
      todayPending: false,
      airWeekday: null,
    });
    expect(itemA.progress).toMatchObject({
      episode: "2",
      currentTime: 300,
      totalTime: 1000,
    });
    expect(itemA.progress!.ratio).toBeCloseTo(0.3, 5);
    expect(itemA.latestEpisodeAt).toBeTruthy();

    const itemB = data.items.find((item) => item.animeId === animeBId)!;
    expect(itemB).toMatchObject({
      latestEpisode: "14",
      episodesCount: 2,
      watchedEpisode: null,
      unwatchedCount: 2,
      state: "continue",
      action: "resume",
      targetEpisode: "13",
      todayPending: false,
    });
    expect(itemB.progress).toMatchObject({
      episode: "13",
      currentTime: 500,
      totalTime: 1000,
    });

    const itemE = data.items.find((item) => item.animeId === animeEId)!;
    expect(itemE).toMatchObject({
      bgmid: BGM_E,
      latestEpisode: "2",
      episodesCount: 2,
      watchedEpisode: "2",
      unwatchedCount: 0,
      state: "today",
      action: "detail",
      targetEpisode: null,
      todayPending: true,
      airWeekday: todayWeekday,
    });
    // 日历兜底海报
    expect(itemE.poster).toBe("https://example.com/cal_e.jpg");

    const itemC = data.items.find((item) => item.animeId === animeCId)!;
    expect(itemC).toMatchObject({
      episodesCount: 2,
      watchedEpisode: "2",
      unwatchedCount: 0,
      state: "caughtUp",
      action: "detail",
      targetEpisode: null,
      todayPending: false,
    });

    const itemD = data.items.find((item) => item.animeId === animeDId)!;
    expect(itemD).toMatchObject({
      episodesCount: 0,
      latestEpisode: null,
      state: "empty",
      action: "detail",
      todayPending: false,
    });

    await expectNoDriveScanOrFileWrite();
  });

  it("切换追番状态后实时反映（status=0 立即移出追番动态）", async () => {
    await db.delete(follow).where(eq(follow.user_id, userID));
    await db.insert(follow).values([
      { user_id: userID, anime_id: animeAId, status: 2 },
      { user_id: userID, anime_id: animeCId, status: 1 },
    ]);

    const res = await getFeed(token);
    expect(res.status).toBe(200);
    const data = res.body.data as FollowFeedData;
    expect(data.items.map((item) => item.animeId)).toEqual([animeCId]);
    expect(data.counts).toMatchObject({
      continue: 0,
      new: 0,
      today: 0,
      caughtUp: 1,
      empty: 0,
      unread: 0,
      todayPending: 0,
    });
    await expectNoDriveScanOrFileWrite();
  });
});