import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import supertest from "supertest";
import { eq, inArray } from "drizzle-orm";

const { mockGetBangumiCalendar, mockCreateDriver } = vi.hoisted(() => ({
  mockGetBangumiCalendar: vi.fn(),
  mockCreateDriver: vi.fn(() => {
    throw new Error("airing schedule must not create filesystem drivers");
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
import { drives } from "../../common/database/schema/drive.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { follow } from "../../common/database/schema/follow.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { settings } from "../../common/database/schema/settings.js";
import { subjects } from "../../common/database/schema/bangumi-subjects.js";
import { subjectEpisodes } from "../../common/database/schema/bangumi-episodes.js";
import { subjectInfobox } from "../../common/database/schema/bangumi-subject-infobox.js";
import {
  beijingDateString,
  currentBeijingSeason,
  getWeekDates,
  isoWeekdayOfDateString,
} from "../../common/tools/beijing-time.js";
import type { AiringScheduleData, AiringScheduleItem } from "@lavaanime/shared";
import { invalidateAiringScheduleCache } from "../../services/v2/anime/airing-schedule.js";
import {
  CALENDAR_SNAPSHOT_KEY,
  resetBangumiCalendarCacheForTest,
} from "../../services/v2/bangumi/calendar.js";

const request = supertest(app);
const TS = Date.now();
const FILE_171 =
  "[ANi] 黑色五葉草 Season 2 - 171 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4";
const FILE_180 =
  "[ANi] 黑色五葉草 Season 2 - 180 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4";
const FILE_03 =
  "[Studio GreenTea] Ao no Hako S2 [03][WebRip][HEVC-10bit 1080p AAC][JPSC].mkv";
const FILE_34 =
  "[LoliHouse] Ao no Hako - 34 [WebRip 1080p HEVC-10bit AAC ASSx2].mkv";

const BGM_BASE = 710_000_000 + (TS % 20_000_000);
const BGM_A = BGM_BASE;
const BGM_B = BGM_BASE + 1;
const BGM_U1 = BGM_BASE + 2;
const BGM_U2 = BGM_BASE + 3;

const NAME_A = `时间表测试A${TS}`;
const NAME_B = `时间表测试B${TS}`;
const NAME_C = `时间表测试C${TS}`;
const NO_SYNC_DRIVE = `sched-nosync-${TS}`;
const INVITE_CODE = `SCHED_${TS}`;
const INVITE_NAME = `sched_${TS}`;

const now = new Date();
const season = currentBeijingSeason(now);
const today = beijingDateString(now);
const weekDates = getWeekDates(today);
const todayWeekday = isoWeekdayOfDateString(today) ?? 1;
const otherWeekday = ((todayWeekday % 7) + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
const seasonMonth = /^(\d{1,2})月/.exec(season.type)?.[1] ?? "10";

let animeAId = 0;
let animeBId = 0;
let animeCId = 0;
let subjectAId = 0;
let subjectBId = 0;
let createdPaths: string[] = [];
let fileRowsBefore: Array<Record<string, unknown>> = [];

function buildCalendar() {
  const item = (id: number, nameCn: string, image: string, score: number) => ({
    id,
    name: `Original ${id}`,
    name_cn: nameCn,
    images: { large: image, common: image },
    rating: { score, rank: 1000 },
    air_date: today,
  });
  return [
    {
      weekday: { id: 3, en: "Wed" },
      items: [item(BGM_A, "日历上的A", "https://example.com/cal_a.jpg", 6.6)],
    },
    {
      weekday: { id: todayWeekday, en: "Today" },
      items: [
        item(BGM_B, `时间表B${TS}`, "https://example.com/cal_b.jpg", 7.9),
        item(BGM_U1, "未收录番剧一", "https://example.com/unlisted1.jpg", 6.8),
      ],
    },
    {
      weekday: { id: otherWeekday, en: "Other" },
      items: [item(BGM_U2, "未收录番剧二", "https://example.com/unlisted2.jpg", 7.2)],
    },
  ];
}

function allItems(data: AiringScheduleData): AiringScheduleItem[] {
  return [...data.days.flatMap((day) => day.items), ...data.unscheduled];
}

function findItemByAnimeId(
  data: AiringScheduleData,
  animeId: number
): AiringScheduleItem | undefined {
  return allItems(data).find((item) => item.animeId === animeId);
}

function findItemByBgmid(
  data: AiringScheduleData,
  bgmid: number
): AiringScheduleItem | undefined {
  return allItems(data).find((item) => item.bgmid === bgmid);
}

function dayOf(data: AiringScheduleData, weekday: number) {
  return data.days.find((day) => day.weekday === weekday);
}

function pathOf(animeName: string, relative: string): string {
  return `/${season.year}/${season.type}/${animeName}/${relative}`;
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

async function getSchedule(query: Record<string, string> = {}, token?: string) {
  const req = request.get("/v2/anime/airing-schedule/get").query(query);
  if (token) req.set("Authorization", token);
  return req;
}

beforeAll(async () => {
  await db.delete(drives).where(eq(drives.id, NO_SYNC_DRIVE));
  await db.insert(drives).values({
    id: NO_SYNC_DRIVE,
    name: NO_SYNC_DRIVE,
    description: "",
    type: "alist",
    config: {},
    enabled: 1,
    librarySync: 0,
  });

  const insertedAnime = await db
    .insert(anime)
    .values([
      {
        year: season.year,
        type: season.type,
        name: NAME_A,
        title: `时间表测试番剧A${TS}`,
        bgmid: String(BGM_A),
        poster: "https://example.com/poster_a.jpg",
        deleted: 0,
        episode_start: null,
      },
      {
        year: season.year,
        type: season.type,
        name: NAME_B,
        title: `时间表测试番剧B${TS}`,
        bgmid: String(BGM_B),
        poster: null,
        deleted: 0,
        episode_start: 12,
      },
      {
        year: season.year,
        type: season.type,
        name: NAME_C,
        title: `未定番剧C${TS}`,
        bgmid: null,
        poster: "https://example.com/poster_c.jpg",
        deleted: 0,
        episode_start: null,
      },
    ])
    .$returningId();
  animeAId = insertedAnime[0].id;
  animeBId = insertedAnime[1].id;
  animeCId = insertedAnime[2].id;

  const insertedSubjects = await db
    .insert(subjects)
    .values([
      {
        bgmid: BGM_A,
        type: 2,
        name: "Test Schedule A",
        name_cn: `时间表A${TS}`,
        date: `${season.year.replace(/年$/, "")}-${seasonMonth}`,
        eps: 12,
        rating_score: "8.2",
        rating_rank: 321,
        image_large: "https://example.com/subject_a.jpg",
      },
      {
        bgmid: BGM_B,
        type: 2,
        name: "Test Schedule B",
        name_cn: `时间表B${TS}`,
        date: `${season.year.replace(/年$/, "")}-${seasonMonth}`,
        eps: 12,
        rating_score: "7.1",
        rating_rank: 654,
        image_large: "https://example.com/subject_b.jpg",
      },
    ])
    .$returningId();
  subjectAId = insertedSubjects[0].id;
  subjectBId = insertedSubjects[1].id;

  await db.insert(subjectEpisodes).values({
    subject_id: subjectAId,
    type: 0,
    sort: "1",
    ep: 1,
    airdate: weekDates[0],
  });
  await db.insert(subjectInfobox).values({
    subject_id: subjectAId,
    key: "放送时间",
    value: "22:00",
    sort_order: 0,
  });

  const old = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
  const older = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const fileRows = [
    // A：今日更新的最新一集 + 更早一集；另含应被忽略的字幕/删除行/目录行
    {
      driveId: "1A",
      path: pathOf(NAME_A, "E180.mp4"),
      name: FILE_180,
      firstSeenAt: now,
      type: "file",
      deleted: 0,
    },
    {
      driveId: "1A",
      path: pathOf(NAME_A, "E171.mp4"),
      name: FILE_171,
      firstSeenAt: old,
      type: "file",
      deleted: 0,
    },
    {
      driveId: "1A",
      path: pathOf(NAME_A, "sub.ass"),
      name: FILE_180.replace(/\.mp4$/, ".ass"),
      firstSeenAt: now,
      type: "file",
      deleted: 0,
    },
    {
      driveId: "1A",
      path: pathOf(NAME_A, "deleted-E34.mp4"),
      name: FILE_34,
      firstSeenAt: now,
      type: "file",
      deleted: 1,
    },
    {
      driveId: "1A",
      path: pathOf(NAME_A, "Extras"),
      name: "Extras",
      firstSeenAt: now,
      type: "dir",
      deleted: 0,
    },
    // B：有效行集数 3 + episode_start=12 => 14；禁用节点/不参与入库节点上的高集数行必须忽略
    {
      driveId: "1A",
      path: pathOf(NAME_B, "E03.mkv"),
      name: FILE_03,
      firstSeenAt: old,
      type: "file",
      deleted: 0,
    },
    {
      driveId: "2B",
      path: pathOf(NAME_B, "E03.mkv"),
      name: FILE_171,
      firstSeenAt: now,
      type: "file",
      deleted: 0,
    },
    {
      driveId: NO_SYNC_DRIVE,
      path: pathOf(NAME_B, "E180.mp4"),
      name: FILE_180,
      firstSeenAt: now,
      type: "file",
      deleted: 0,
    },
    // C：没有元数据也没有日历条目，落入待定
    {
      driveId: "1A",
      path: pathOf(NAME_C, "E34.mkv"),
      name: FILE_34,
      firstSeenAt: older,
      type: "file",
      deleted: 0,
    },
  ];

  createdPaths = fileRows.map((row) => row.path);
  await db.insert(fileIndex).values(
    fileRows.map((row) => ({
      ...row,
      size: 1024,
    }))
  );
  fileRowsBefore = await snapshotFileRows();
});

beforeEach(() => {
  resetBangumiCalendarCacheForTest();
  invalidateAiringScheduleCache();
  mockCreateDriver.mockClear();
  mockGetBangumiCalendar.mockReset();
  mockGetBangumiCalendar.mockResolvedValue(buildCalendar());
});

afterEach(async () => {
  await db.delete(follow).where(inArray(follow.anime_id, [animeAId, animeBId, animeCId]));
});

afterAll(async () => {
  invalidateAiringScheduleCache();
  resetBangumiCalendarCacheForTest();

  await db.delete(follow).where(inArray(follow.anime_id, [animeAId, animeBId, animeCId]));
  await db.delete(fileIndex).where(inArray(fileIndex.path, createdPaths));
  await db.delete(anime).where(inArray(anime.id, [animeAId, animeBId, animeCId]));
  await db.delete(subjectEpisodes).where(inArray(subjectEpisodes.subject_id, [subjectAId, subjectBId]));
  await db.delete(subjectInfobox).where(inArray(subjectInfobox.subject_id, [subjectAId, subjectBId]));
  await db.delete(subjects).where(inArray(subjects.id, [subjectAId, subjectBId]));
  await db.delete(drives).where(eq(drives.id, NO_SYNC_DRIVE));
  await db.delete(settings).where(eq(settings.key, CALENDAR_SNAPSHOT_KEY));
  await db.delete(inviteCode).where(eq(inviteCode.code, INVITE_CODE));
});

describe("GET /v2/anime/airing-schedule/get（合集子目录）", () => {
  it("合集子目录内 12 集正片推导 latestEpisode = 12，特典目录不影响结果", async () => {
    const animeName = `合集解析测试${TS}`;
    const folder =
      "[亿次研同好会&三明治摆烂组] 日本三国 [01-12 修正合集][简日内嵌][WebRip H264 8bit 1080P AAC]";
    const nameOf = (episode: number) =>
      `[Billion Meta Lab&smzase] Nippon Sangoku - S01E${String(episode).padStart(2, "0")} - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4`;
    const paths: string[] = [];
    let animeId = 0;

    const inserted = await db
      .insert(anime)
      .values({
        year: season.year,
        type: season.type,
        name: animeName,
        title: animeName,
        bgmid: null,
        deleted: 0,
        episode_start: 1,
      })
      .$returningId();
    animeId = inserted[0].id;

    try {
      const rows = [];
      for (let episode = 1; episode <= 12; episode++) {
        const fileName = nameOf(episode);
        const path = pathOf(animeName, `${folder}/${fileName}`);
        paths.push(path);
        rows.push({
          driveId: "1A",
          path,
          name: fileName,
          size: 1024,
          type: "file",
          deleted: 0,
          firstSeenAt: new Date(now.getTime() - (13 - episode) * 1000),
        });
      }
      for (const special of ["SP/01.mp4", "OVA/01.mp4", "特典/01.mp4"]) {
        const path = pathOf(animeName, special);
        paths.push(path);
        rows.push({
          driveId: "1A",
          path,
          name: "01.mp4",
          size: 1024,
          type: "file",
          deleted: 0,
          firstSeenAt: now,
        });
      }
      await db.insert(fileIndex).values(rows);
      invalidateAiringScheduleCache();

      const res = await getSchedule();
      expect(res.status).toBe(200);
      const item = findItemByAnimeId(res.body.data as AiringScheduleData, animeId);
      expect(item).toBeDefined();
      expect(item!.latestEpisode).toBe("12");
    } finally {
      invalidateAiringScheduleCache();
      if (paths.length > 0) {
        await db.delete(fileIndex).where(inArray(fileIndex.path, paths));
      }
      await db.delete(anime).where(eq(anime.id, animeId));
    }
  });
});

describe("GET /v2/anime/airing-schedule/get", () => {
  it("默认 scope=site：返回北京时间今天、7 天分桶、站内条目与最新集数", async () => {
    const res = await getSchedule();
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);

    const data = res.body.data as AiringScheduleData;
    expect(data.timezone).toBe("Asia/Shanghai");
    expect(data.today).toBe(today);
    expect(data.season).toEqual(season);
    expect(data.source).toBe("bangumi");
    expect(data.stale).toBe(false);

    expect(data.days).toHaveLength(7);
    expect(data.days.map((day) => day.label)).toEqual([
      "周一",
      "周二",
      "周三",
      "周四",
      "周五",
      "周六",
      "周日",
    ]);
    expect(data.days.map((day) => day.date)).toEqual(weekDates);
    expect(data.days.filter((day) => day.isToday)).toHaveLength(1);
    expect(dayOf(data, todayWeekday)?.isToday).toBe(true);

    // 默认不包含未收录新番
    expect(allItems(data).every((item) => item.inSite)).toBe(true);
    expect(findItemByBgmid(data, BGM_U1)).toBeUndefined();
    expect(findItemByBgmid(data, BGM_U2)).toBeUndefined();

    // A：episode airdate 优先于日历星期（日历放在周三），JST 22:00 -> 北京 21:00
    const itemA = findItemByAnimeId(data, animeAId);
    expect(itemA).toBeDefined();
    expect(itemA).toMatchObject({
      bgmid: BGM_A,
      animeId: animeAId,
      inSite: true,
      name: `时间表A${TS}`,
      originalName: "Test Schedule A",
      poster: "https://example.com/poster_a.jpg",
      ratingScore: 8.2,
      ratingRank: 321,
      weekday: 1,
      airDate: weekDates[0],
      airTime: "21:00",
      latestEpisode: "180",
      updatedToday: true,
      isFollowed: false,
      followStatus: null,
      bangumiUrl: `https://bgm.tv/subject/${BGM_A}`,
    });
    expect(dayOf(data, 1)?.items.some((item) => item.animeId === animeAId)).toBe(true);
    expect(dayOf(data, 3)?.items.some((item) => item.animeId === animeAId)).toBe(false);

    // B：无本地元数据 -> 使用日历星期；episode_start=12 将 [03] 偏移为 14
    const itemB = findItemByAnimeId(data, animeBId);
    expect(itemB).toBeDefined();
    expect(itemB).toMatchObject({
      bgmid: BGM_B,
      animeId: animeBId,
      inSite: true,
      name: `时间表B${TS}`,
      poster: "https://example.com/subject_b.jpg",
      ratingScore: 7.1,
      ratingRank: 654,
      weekday: todayWeekday,
      airTime: null,
      latestEpisode: "14",
      updatedToday: false,
      bangumiUrl: `https://bgm.tv/subject/${BGM_B}`,
    });
    expect(dayOf(data, todayWeekday)?.items.some((item) => item.animeId === animeBId)).toBe(true);

    // C：无元数据/无日历 -> 待定
    const itemC = findItemByAnimeId(data, animeCId);
    expect(itemC).toBeDefined();
    expect(itemC).toMatchObject({
      bgmid: null,
      animeId: animeCId,
      inSite: true,
      weekday: null,
      latestEpisode: "34",
      updatedToday: false,
      bangumiUrl: null,
    });
    expect(data.unscheduled.some((item) => item.animeId === animeCId)).toBe(true);

    // 快照写入 settings，且未发生任何扫盘或 file_index 写入
    const snapshotRows = await db.select().from(settings).where(eq(settings.key, CALENDAR_SNAPSHOT_KEY));
    expect(snapshotRows).toHaveLength(1);
    await expectNoDriveScanOrFileWrite();
  });

  it("scope=all：追加未收录条目并保持站内条目在未收录之前", async () => {
    const res = await getSchedule({ scope: "all" });
    expect(res.status).toBe(200);
    const data = res.body.data as AiringScheduleData;

    const unlisted1 = findItemByBgmid(data, BGM_U1);
    expect(unlisted1).toBeDefined();
    expect(unlisted1).toMatchObject({
      bgmid: BGM_U1,
      animeId: null,
      inSite: false,
      name: "未收录番剧一",
      originalName: `Original ${BGM_U1}`,
      poster: "https://example.com/unlisted1.jpg",
      ratingScore: 6.8,
      weekday: todayWeekday,
      latestEpisode: null,
      updatedToday: false,
      isFollowed: false,
      followStatus: null,
      bangumiUrl: `https://bgm.tv/subject/${BGM_U1}`,
    });
    expect(dayOf(data, todayWeekday)?.items.some((item) => item.bgmid === BGM_U1)).toBe(true);

    const unlisted2 = findItemByBgmid(data, BGM_U2);
    expect(unlisted2).toBeDefined();
    expect(unlisted2?.animeId).toBeNull();
    expect(unlisted2?.poster).toBe("https://example.com/unlisted2.jpg");
    expect(dayOf(data, otherWeekday)?.items.some((item) => item.bgmid === BGM_U2)).toBe(true);

    // 站内条目不会被未收录条目覆盖或重复
    expect(allItems(data).filter((item) => item.bgmid === BGM_B)).toHaveLength(1);
    expect(findItemByBgmid(data, BGM_B)?.inSite).toBe(true);

    const todayItems = dayOf(data, todayWeekday)?.items ?? [];
    const siteIndex = todayItems.findIndex((item) => item.animeId === animeBId);
    const unlistedIndex = todayItems.findIndex((item) => item.bgmid === BGM_U1);
    expect(siteIndex).toBeGreaterThanOrEqual(0);
    expect(unlistedIndex).toBeGreaterThan(siteIndex);

    await expectNoDriveScanOrFileWrite();
  });

  it("scope 非法时返回 400", async () => {
    const res = await getSchedule({ scope: "invalid" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(400);
  });

  it("登录用户叠加追番状态，未登录不返回追番信息", async () => {
    await db.insert(inviteCode).values({
      code: INVITE_CODE,
      code_creator: 1,
      expiration_time: null,
    });
    await request.post("/v2/user/register").send({
      email: `${INVITE_NAME}@t.com`,
      password: "ScheduleTest1",
      name: INVITE_NAME,
      inviteCode: INVITE_CODE,
    });
    const loginRes = await request.post("/v2/user/login").send({
      account: INVITE_NAME,
      password: "ScheduleTest1",
    });
    const token = loginRes.body.data.token.value;

    const followA = await request
      .post("/v2/anime/follow/edit")
      .set("Authorization", token)
      .send({ id: animeAId, status: 2 });
    expect(followA.status).toBe(200);
    const followB = await request
      .post("/v2/anime/follow/edit")
      .set("Authorization", token)
      .send({ id: animeBId, status: 1 });
    expect(followB.status).toBe(200);

    const loginResSchedule = await getSchedule({ scope: "site" }, token);
    expect(loginResSchedule.status).toBe(200);
    const loggedInData = loginResSchedule.body.data as AiringScheduleData;
    expect(findItemByAnimeId(loggedInData, animeAId)).toMatchObject({
      isFollowed: true,
      followStatus: 2,
    });
    expect(findItemByAnimeId(loggedInData, animeBId)).toMatchObject({
      isFollowed: true,
      followStatus: 1,
    });
    expect(findItemByAnimeId(loggedInData, animeCId)).toMatchObject({
      isFollowed: false,
      followStatus: null,
    });

    const loginResAll = await getSchedule({ scope: "all" }, token);
    const loggedInAll = loginResAll.body.data as AiringScheduleData;
    expect(findItemByBgmid(loggedInAll, BGM_U1)).toMatchObject({
      isFollowed: false,
      followStatus: null,
    });

    const anonymousRes = await getSchedule({ scope: "site" });
    const anonymousData = anonymousRes.body.data as AiringScheduleData;
    expect(findItemByAnimeId(anonymousData, animeAId)).toMatchObject({
      isFollowed: false,
      followStatus: null,
    });
    expect(findItemByAnimeId(anonymousData, animeBId)).toMatchObject({
      isFollowed: false,
      followStatus: null,
    });

    await expectNoDriveScanOrFileWrite();
  });

  it("Bangumi 失败且无快照时降级为本地数据", async () => {
    await db.delete(settings).where(eq(settings.key, CALENDAR_SNAPSHOT_KEY));
    resetBangumiCalendarCacheForTest();
    mockGetBangumiCalendar.mockReset();
    mockGetBangumiCalendar.mockRejectedValue(new Error("bangumi unavailable"));

    const res = await getSchedule({ scope: "site" });
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    const data = res.body.data as AiringScheduleData;
    expect(data.source).toBe("local");
    expect(data.stale).toBe(true);

    const itemA = findItemByAnimeId(data, animeAId);
    expect(itemA).toMatchObject({
      weekday: 1,
      airTime: "21:00",
      latestEpisode: "180",
      updatedToday: true,
    });
    // B 失去日历星期来源且没有元数据 -> 落入待定
    expect(findItemByAnimeId(data, animeBId)).toMatchObject({
      weekday: null,
      latestEpisode: "14",
    });
    expect(data.unscheduled.some((item) => item.animeId === animeBId)).toBe(true);
    expect(data.unscheduled.some((item) => item.animeId === animeCId)).toBe(true);
    expect(allItems(data).every((item) => item.inSite)).toBe(true);

    await expectNoDriveScanOrFileWrite();
  });

  it("Bangumi 失败时回退到快照并进入退避", async () => {
    // 先成功一次，把最新日历写入 settings 快照
    const warmRes = await getSchedule({ scope: "site" });
    expect(warmRes.status).toBe(200);
    expect(warmRes.body.data.source).toBe("bangumi");

    resetBangumiCalendarCacheForTest();
    mockGetBangumiCalendar.mockReset();
    mockGetBangumiCalendar.mockRejectedValue(new Error("bangumi down"));

    const res = await getSchedule({ scope: "site" });
    expect(res.status).toBe(200);
    const data = res.body.data as AiringScheduleData;
    expect(data.source).toBe("snapshot");
    expect(data.stale).toBe(true);
    expect(findItemByAnimeId(data, animeBId)?.weekday).toBe(todayWeekday);
    expect(findItemByAnimeId(data, animeAId)?.weekday).toBe(1);
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);

    // 失败退避期间不再请求 Bangumi
    invalidateAiringScheduleCache();
    const seconds = await getSchedule({ scope: "site" });
    expect(seconds.status).toBe(200);
    expect((seconds.body.data as AiringScheduleData).source).toBe("snapshot");
    expect(mockGetBangumiCalendar).toHaveBeenCalledTimes(1);

    await expectNoDriveScanOrFileWrite();
  });
});
