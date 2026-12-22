import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from "vitest";
import supertest from "supertest";
import type { Server } from "node:http";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { seasonVoteChoice } from "../../common/database/schema/season-vote-choice.js";
import { seasonVoteBallot } from "../../common/database/schema/season-vote-ballot.js";
import { seasonVoteOption } from "../../common/database/schema/season-vote-option.js";
import { seasonVotePoll } from "../../common/database/schema/season-vote-poll.js";
import { getFormattedPassword } from "../../services/v2/user/password.js";
import { updateUserPermission } from "../../services/v2/user/profile.js";
import { insertTestUser } from "../helpers/user.js";
import {
  getBangumiSubjects,
  searchBangumiSubjects,
} from "../../services/v2/bangumi/api.js";
import {
  isR18OrHentaiSubject,
  shouldAutoHideBangumiSubject,
} from "../../services/v2/vote/subject-filter.js";
import { getVoteEarlyPremiereRange } from "@lavaanime/shared";

vi.mock("../../services/v2/bangumi/api.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/v2/bangumi/api.js")>();
  return {
    ...actual,
    searchBangumiSubjects: vi.fn(),
    getBangumiSubjects: vi.fn(),
  };
});

const mockSearch = vi.mocked(searchBangumiSubjects);
const mockGetSubject = vi.mocked(getBangumiSubjects);

const EMPTY_SEARCH = { total: 0, data: [] } as const;

function mockImportSearch(main: unknown, early: unknown = EMPTY_SEARCH) {
  mockSearch.mockResolvedValueOnce(main as never);
  mockSearch.mockResolvedValueOnce(early as never);
}

const TS = Date.now();
const PASSWORD = "VotePass123";
const DAY = 24 * 60 * 60 * 1000;

let server: Server;
let request: ReturnType<typeof supertest>;

interface TestUser {
  id: number;
  name: string;
  token: string;
}

let admin: TestUser;
let user1: TestUser;
let user2: TestUser;
let users: TestUser[] = [];
let seq = 0;

function uniqueName(prefix: string): string {
  seq += 1;
  return `${prefix}_${TS}_${seq}`;
}

async function createTestUser(prefix: string, isAdmin = false): Promise<TestUser> {
  const name = uniqueName(prefix);
  const pass = await getFormattedPassword(PASSWORD);
  const id = await insertTestUser(`${name}@t.com`, pass, name);
  if (isAdmin) await updateUserPermission(id, { admin: true });
  const login = await request
    .post("/v2/user/login")
    .send({ account: name, password: PASSWORD });
  expect(login.status).toBe(200);
  return { id, name, token: login.body.data.token.value };
}

function auth(token: string) {
  return { Authorization: token };
}

async function cleanupVotes() {
  await db.delete(seasonVoteChoice);
  await db.delete(seasonVoteBallot);
  await db.delete(seasonVoteOption);
  await db.delete(seasonVotePoll);
}

function dateIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

async function createPoll(
  overrides: Record<string, unknown> = {},
): Promise<number> {
  const payload = {
    title: "2027年1月冬季新番收录投票",
    seasonYear: 2027,
    seasonMonth: 1,
    description: "每人最多选择 2 部，请在截止前完成投票。",
    guideLinks: [
      { title: "Bangumi 导视", url: "https://bgm.tv/index/1" },
      { title: "laPlace", url: "https://laplace.example.com/2027winter" },
    ],
    maxVotes: 2,
    plannedCount: 2,
    startTime: dateIso(-60 * 60 * 1000),
    endTime: dateIso(7 * DAY),
    status: "open",
    showOnHome: true,
    showOnIndex: true,
    showLiveVotes: true,
    ...overrides,
  };
  const res = await request
    .post("/v2/admin/vote/save")
    .set(auth(admin.token))
    .send(payload);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data.id as number;
}

function rawSubject(
  id: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    name: `Original ${id}`,
    name_cn: `候选番剧${id}`,
    air_date: "2027-01-15",
    images: {
      large: `https://lain.bgm.tv/pic/cover/l/${id}.jpg`,
      common: `https://lain.bgm.tv/pic/cover/c/${id}.jpg`,
    },
    tags: [
      { name: "科幻", count: 100 },
      { name: "日本", count: 200 },
      { name: "冒险", count: 80 },
    ],
    summary: `候选番剧 ${id} 的简介`,
    platform: "TV",
    ...overrides,
  };
}

async function addOptionByApi(
  pollId: number,
  bgmid: number,
  overrides: Record<string, unknown> = {},
): Promise<number> {
  mockGetSubject.mockResolvedValueOnce(rawSubject(bgmid, overrides) as never);
  const res = await request
    .post("/v2/admin/vote/add-option")
    .set(auth(admin.token))
    .send({ pollId, bgmid });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data.id as number;
}

async function submitVoteApi(
  token: string | null,
  payload: Record<string, unknown>,
) {
  const req = request.post("/v2/vote/submit");
  if (token) req.set(auth(token));
  return req.send(payload);
}

async function getAdminDetail(pollId: number) {
  const res = await request
    .get(`/v2/admin/vote/detail?id=${pollId}`)
    .set(auth(admin.token));
  expect(res.status).toBe(200);
  return res.body.data;
}

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  request = supertest(server);
  admin = await createTestUser("vote_admin", true);
  user1 = await createTestUser("vote_user1");
  user2 = await createTestUser("vote_user2");
  users = await Promise.all([
    createTestUser("vote_c1"),
    createTestUser("vote_c2"),
    createTestUser("vote_c3"),
    createTestUser("vote_c4"),
  ]);
});

beforeEach(async () => {
  vi.resetAllMocks();
  await cleanupVotes();
});

afterAll(async () => {
  await cleanupVotes();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe("权限与访客访问", () => {
  it("后台接口仅管理员可访问，游客与普通用户被拒绝", async () => {
    const guest = await request.get("/v2/admin/vote/list");
    expect(guest.status).toBe(403);
    expect(guest.body.code).toBe(403);

    const normal = await request
      .get("/v2/admin/vote/list")
      .set(auth(user1.token));
    expect(normal.status).toBe(403);

    const guestSave = await request.post("/v2/admin/vote/save").send({});
    expect(guestSave.status).toBe(403);

    const adminList = await request
      .get("/v2/admin/vote/list")
      .set(auth(admin.token));
    expect(adminList.status).toBe(200);
    expect(adminList.body.data).toEqual([]);
  });

  it("游客读取公开接口不返回 401，提交投票需要登录", async () => {
    const active = await request.get("/v2/vote/active");
    expect(active.status).toBe(200);
    expect(active.body.data).toBeNull();

    const list = await request.get("/v2/vote/list");
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);

    const detail = await request.get("/v2/vote/detail");
    expect(detail.status).toBe(404);
    expect(detail.body.code).toBe(404);

    const submit = await submitVoteApi(null, { pollId: 1, optionIds: [1] });
    expect(submit.status).toBe(401);
  });

  it("草稿投票仅在后台可见，前台接口不可见", async () => {
    const pollId = await createPoll({ status: "draft" });
    await addOptionByApi(pollId, 800001);

    const active = await request.get("/v2/vote/active");
    expect(active.body.data).toBeNull();
    const list = await request.get("/v2/vote/list");
    expect(list.body.data).toEqual([]);
    const detail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(detail.status).toBe(404);

    const adminDetail = await getAdminDetail(pollId);
    expect(adminDetail.poll.status).toBe("draft");
    expect(adminDetail.options).toHaveLength(1);
  });

  it("草稿预览仅管理员 preview=1 放行，普通用户与游客始终 404", async () => {
    const pollId = await createPoll({ status: "draft" });
    const visibleOption = await addOptionByApi(pollId, 800011);
    const hiddenOption = await addOptionByApi(pollId, 800012);
    await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [hiddenOption], hidden: true });

    const adminPreview = await request
      .get(`/v2/vote/detail?id=${pollId}&preview=1`)
      .set(auth(admin.token));
    expect(adminPreview.status).toBe(200);
    expect(adminPreview.body.data.isPreview).toBe(true);
    expect(adminPreview.body.data.poll.status).toBe("draft");
    expect(adminPreview.body.data.options.map((o: { id: number }) => o.id)).toEqual([
      visibleOption,
    ]);
    expect(adminPreview.body.data.totalVoters).toBeNull();

    const adminPreviewTrue = await request
      .get(`/v2/vote/detail?id=${pollId}&preview=true`)
      .set(auth(admin.token));
    expect(adminPreviewTrue.status).toBe(200);

    const adminNoPreview = await request
      .get(`/v2/vote/detail?id=${pollId}`)
      .set(auth(admin.token));
    expect(adminNoPreview.status).toBe(404);

    const userPreview = await request
      .get(`/v2/vote/detail?id=${pollId}&preview=1`)
      .set(auth(user1.token));
    expect(userPreview.status).toBe(404);
    expect(userPreview.body.code).toBe(404);

    const guestPreview = await request.get(
      `/v2/vote/detail?id=${pollId}&preview=true`
    );
    expect(guestPreview.status).toBe(404);

    const submitDraft = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [visibleOption],
    });
    expect(submitDraft.status).toBe(400);

    await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        id: pollId,
        title: "2027年1月冬季新番收录投票",
        seasonYear: 2027,
        seasonMonth: 1,
        startTime: dateIso(-3600_000),
        endTime: dateIso(DAY),
        status: "open",
      });
    const openWithPreview = await request
      .get(`/v2/vote/detail?id=${pollId}&preview=1`)
      .set(auth(user1.token));
    expect(openWithPreview.status).toBe(200);
    expect(openWithPreview.body.data.isPreview).toBeUndefined();
  });
});

describe("后台投票配置管理", () => {
  it("创建校验：截止时间、maxVotes、链接格式非法时返回 400", async () => {
    const base = {
      title: "校验测试",
      seasonYear: 2027,
      seasonMonth: 1,
      startTime: dateIso(0),
      endTime: dateIso(DAY),
    };
    const badRange = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, startTime: dateIso(DAY), endTime: dateIso(0) });
    expect(badRange.status).toBe(400);
    expect(badRange.body.message).toContain("截止时间");

    const equalRange = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, startTime: dateIso(DAY), endTime: dateIso(DAY) });
    expect(equalRange.status).toBe(400);

    const badMax = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, maxVotes: 0 });
    expect(badMax.status).toBe(400);

    const bigMax = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, maxVotes: 51 });
    expect(bigMax.status).toBe(400);

    const badLink = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        ...base,
        guideLinks: [{ title: "非法", url: "javascript:alert(1)" }],
      });
    expect(badLink.status).toBe(400);

    const badTitle = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, title: "   " });
    expect(badTitle.status).toBe(400);
  });

  it("创建、查看、编辑、克隆模板与删除投票", async () => {
    const pollId = await createPoll({
      description: "规则说明",
      plannedCount: 30,
    });
    const created = await getAdminDetail(pollId);
    expect(created.poll.title).toBe("2027年1月冬季新番收录投票");
    expect(created.poll.description).toBe("规则说明");
    expect(created.poll.guideLinks).toHaveLength(2);
    expect(created.poll.maxVotes).toBe(2);
    expect(created.poll.plannedCount).toBe(30);
    expect(created.poll.phase).toBe("open");
    expect(created.poll.showOnHome).toBe(true);
    expect(created.poll.showOnIndex).toBe(true);
    expect(created.poll.showLiveVotes).toBe(true);
    expect(created.options).toEqual([]);
    expect(created.ballots).toEqual([]);

    const listRes = await request
      .get("/v2/admin/vote/list")
      .set(auth(admin.token));
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(pollId);
    expect(listRes.body.data[0].optionCount).toBe(0);

    const updateRes = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        id: pollId,
        title: "2027年1月冬季新番收录投票（修订）",
        seasonYear: 2027,
        seasonMonth: 1,
        description: "新规则",
        plannedCount: null,
        maxVotes: 3,
        startTime: new Date(created.poll.startTime).toISOString(),
        endTime: dateIso(10 * DAY),
        status: "open",
        showOnHome: false,
        showOnIndex: true,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.id).toBe(pollId);
    const updated = await getAdminDetail(pollId);
    expect(updated.poll.title).toContain("修订");
    expect(updated.poll.description).toBe("新规则");
    expect(updated.poll.plannedCount).toBeNull();
    expect(updated.poll.maxVotes).toBe(3);
    expect(updated.poll.guideLinks).toHaveLength(2);
    expect(updated.poll.showOnHome).toBe(false);

    const invalidUpdate = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        id: pollId,
        title: "非法时间",
        seasonYear: 2027,
        seasonMonth: 1,
        startTime: dateIso(5 * DAY),
        endTime: dateIso(DAY),
      });
    expect(invalidUpdate.status).toBe(400);

    const cloneRes = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        cloneFromPollId: pollId,
        title: "2027年4月春季新番收录投票",
        seasonYear: 2027,
        seasonMonth: 4,
        startTime: dateIso(11 * DAY),
        endTime: dateIso(18 * DAY),
      });
    expect(cloneRes.status).toBe(200);
    const cloneId = cloneRes.body.data.id;
    expect(cloneId).not.toBe(pollId);
    const clone = await getAdminDetail(cloneId);
    expect(clone.poll.description).toBe("新规则");
    expect(clone.poll.guideLinks).toHaveLength(2);
    expect(clone.poll.maxVotes).toBe(3);
    expect(clone.poll.status).toBe("draft");
    expect(clone.poll.seasonMonth).toBe(4);
    expect(clone.poll.showLiveVotes).toBe(true);
    expect(clone.options).toEqual([]);

    const delRes = await request
      .post("/v2/admin/vote/delete")
      .set(auth(admin.token))
      .send({ id: pollId });
    expect(delRes.status).toBe(200);
    const afterDel = await request
      .get(`/v2/admin/vote/detail?id=${pollId}`)
      .set(auth(admin.token));
    expect(afterDel.status).toBe(404);
    const delAgain = await request
      .post("/v2/admin/vote/delete")
      .set(auth(admin.token))
      .send({ id: pollId });
    expect(delAgain.status).toBe(404);
  });

  it("删除投票会级联清理候选、选票与选择记录", async () => {
    const pollId = await createPoll();
    const optionId = await addOptionByApi(pollId, 800002);
    const submit = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optionId],
      remark: "将随投票删除",
    });
    expect(submit.status).toBe(200);

    const delRes = await request
      .post("/v2/admin/vote/delete")
      .set(auth(admin.token))
      .send({ id: pollId });
    expect(delRes.status).toBe(200);

    expect(await db.select().from(seasonVotePoll)).toHaveLength(0);
    expect(await db.select().from(seasonVoteOption)).toHaveLength(0);
    expect(await db.select().from(seasonVoteBallot)).toHaveLength(0);
    expect(await db.select().from(seasonVoteChoice)).toHaveLength(0);
  });
});

describe("Bangumi 导入与候选管理", () => {
  it("按季度分页导入，过滤异常条目、去重并排序", async () => {
    const pollId = await createPoll();
    mockImportSearch({
      total: 6,
      data: [
        rawSubject(900103, {
          name_cn: "三月番",
          air_date: "2027-03",
          images: { common: "https://lain.bgm.tv/pic/cover/c/900103.jpg" },
        }),
        rawSubject(900101, {
          name_cn: "一月番甲",
          air_date: "2027-01-20",
          tags: [
            { name: "科幻", count: 10 },
            { name: "日本", count: 99 },
            { name: "冒险", count: 30 },
          ],
        }),
        { id: "bad", name_cn: "非法ID" },
        { id: 900199, name: " ", name_cn: "" },
        rawSubject(900102, {
          name: "Name only 900102",
          name_cn: "",
          air_date: "2027-02-05",
        }),
        rawSubject(900101, { name_cn: "重复的一月番", air_date: "2027-01-01" }),
      ],
    });

    const res = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual({
      imported: 3,
      updated: 0,
      total: 3,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });

    expect(mockSearch).toHaveBeenCalledTimes(2);
    expect(mockSearch).toHaveBeenNthCalledWith(1, {
      filter: {
        type: [2],
        air_date: [">=2027-01-01", "<2027-04-01"],
        nsfw: false,
      },
      limit: 20,
      offset: 0,
      sort: "rank",
    });
    expect(mockSearch).toHaveBeenNthCalledWith(2, {
      filter: {
        type: [2],
        air_date: [">=2026-12-18", "<2027-01-01"],
        tag: ["2027年1月"],
        nsfw: false,
      },
      limit: 20,
      offset: 0,
      sort: "rank",
    });

    const detail = await getAdminDetail(pollId);
    expect(detail.options.map((o: { bgmid: number }) => o.bgmid)).toEqual([
      900101, 900102, 900103,
    ]);
    const first = detail.options[0];
    expect(first.title).toBe("一月番甲");
    expect(first.airDate).toBe("2027-01-20");
    expect(first.tags).toEqual(["冒险", "科幻"]);
    const second = detail.options[1];
    expect(second.title).toBe("Name only 900102");
    expect(second.originalTitle).toBe("Name only 900102");
    expect(second.poster).toBe("https://lain.bgm.tv/pic/cover/l/900102.jpg");
    const third = detail.options[2];
    expect(third.title).toBe("三月番");
    expect(third.airDate).toBe("2027-03-01");
    expect(third.poster).toBe("https://lain.bgm.tv/pic/cover/c/900103.jpg");
  });

  it("提前 14 天补查本季先行番，合并去重、过滤里番并自动预隐藏", async () => {
    const pollId = await createPoll();
    mockImportSearch(
      {
        total: 1,
        data: [rawSubject(720001, { name_cn: "一月正番", air_date: "2027-01-10" })],
      },
      {
        total: 4,
        data: [
          rawSubject(718694, {
            name_cn: "魂环",
            name: "スピリットサークル",
            air_date: "2026-12-27",
            tags: [
              { name: "2027年1月", count: 92 },
              { name: "日本", count: 47 },
              { name: "漫画改", count: 135 },
            ],
            meta_tags: ["科幻", "悬疑", "TV", "日本", "漫画改"],
          }),
          rawSubject(562144, {
            name_cn: "三体短篇集：平行之境",
            name: "三体短篇集：平行之境",
            air_date: "2026-12-23",
            platform: "WEB",
            tags: [
              { name: "中国", count: 5 },
              { name: "国产", count: 3 },
              { name: "2027年1月", count: 1 },
            ],
            meta_tags: ["科幻", "中国", "WEB"],
          }),
          rawSubject(699329, {
            name_cn: "カラダにイイ男",
            name: "カラダにイイ男",
            air_date: "2026-12-28",
            tags: [
              { name: "里番", count: 4 },
              { name: "漫画改", count: 2 },
              { name: "2027年1月", count: 1 },
              { name: "日本", count: 1 },
            ],
            meta_tags: ["TV", "日本", "漫画改"],
          }),
          rawSubject(720001, { name_cn: "重复的一月正番", air_date: "2027-01-10" }),
        ],
      }
    );

    const res = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual({
      imported: 3,
      updated: 0,
      total: 3,
      autoHidden: 1,
      earlyPremiereCount: 2,
      skippedR18: 1,
    });

    expect(mockSearch).toHaveBeenNthCalledWith(2, {
      filter: {
        type: [2],
        air_date: [">=2026-12-18", "<2027-01-01"],
        tag: ["2027年1月"],
        nsfw: false,
      },
      limit: 20,
      offset: 0,
      sort: "rank",
    });

    const detail = await getAdminDetail(pollId);
    expect(detail.options.map((o: { bgmid: number }) => o.bgmid)).toEqual([
      562144, 718694, 720001,
    ]);
    expect(detail.options.map((o: { airDate: string }) => o.airDate)).toEqual([
      "2026-12-23",
      "2026-12-27",
      "2027-01-10",
    ]);
    const hiddenByBgm = new Map(
      detail.options.map((o: { bgmid: number; hidden: boolean }) => [o.bgmid, o.hidden])
    );
    expect(hiddenByBgm.get(562144)).toBe(true);
    expect(hiddenByBgm.get(718694)).toBe(false);
    expect(hiddenByBgm.get(720001)).toBe(false);
    expect(hiddenByBgm.has(699329)).toBe(false);

    const publicDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(publicDetail.body.data.options.map((o: { bgmid: number }) => o.bgmid)).toEqual([
      718694, 720001,
    ]);
  });

  it("库里已有的里番条目不会被导入删除或改写，skippedR18 明确计数", async () => {
    const pollId = await createPoll();
    const [inserted] = await db.insert(seasonVoteOption).values({
      pollId,
      bgmid: 699329,
      title: "库里已有的条目",
      originalTitle: null,
      poster: null,
      airDate: "2027-01-03",
      tags: ["里番"],
      summary: "旧简介",
      platform: "TV",
      hidden: false,
      sortOrder: 1,
    });
    mockImportSearch({
      total: 2,
      data: [
        rawSubject(699329, {
          name_cn: "カラダにイイ男",
          air_date: "2027-01-03",
          tags: [
            { name: "里番", count: 4 },
            { name: "漫画改", count: 2 },
            { name: "日本", count: 1 },
          ],
        }),
        rawSubject(740001, { name_cn: "正常番", air_date: "2027-01-04" }),
      ],
    });
    const res = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual({
      imported: 1,
      updated: 0,
      total: 1,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 1,
    });
    const detail = await getAdminDetail(pollId);
    const existing = detail.options.find(
      (o: { id: number }) => o.id === Number(inserted.insertId)
    );
    expect(existing.title).toBe("库里已有的条目");
    expect(existing.summary).toBe("旧简介");
    expect(detail.options.map((o: { bgmid: number }) => o.bgmid).sort()).toEqual([
      699329, 740001,
    ]);
    expect(detail.options.some((o: { bgmid: number }) => o.bgmid === 699329)).toBe(true);
  });

  it("自动预隐藏只在新建条目生效，重复导入保留人工 hidden 状态", async () => {
    const pollId = await createPoll();
    const main = {
      total: 6,
      data: [
        rawSubject(730001, {
          name_cn: "日本 TV 正番",
          air_date: "2027-01-05",
          meta_tags: ["TV", "日本"],
        }),
        rawSubject(730002, {
          name_cn: "美国 TV",
          air_date: "2027-01-06",
          meta_tags: ["TV", "美国"],
          tags: [{ name: "美国", count: 10 }],
        }),
        rawSubject(730003, {
          name_cn: "日本剧场版",
          air_date: "2027-01-07",
          platform: "剧场版",
          meta_tags: ["剧场版", "日本"],
        }),
        rawSubject(730004, {
          name: "Twisted Wonderland",
          name_cn: "扭曲仙境",
          air_date: "2027-01-08",
          platform: "WEB",
          meta_tags: ["WEB", "游戏改"],
          tags: [
            { name: "日本动画", count: 1 },
            { name: "WEB", count: 3 },
          ],
        }),
        rawSubject(730005, {
          name: "Invincible Season 5",
          name_cn: "无敌少侠 第五季",
          air_date: "2027-01-09",
          platform: "WEB",
          meta_tags: ["WEB"],
          tags: [{ name: "WEB", count: 2 }],
        }),
        rawSubject(730006, {
          name_cn: "国产 WEB",
          air_date: "2027-01-10",
          platform: "WEB",
          meta_tags: ["WEB", "中国"],
          tags: [{ name: "中国", count: 5 }],
        }),
      ],
    };
    mockImportSearch(main);

    const first = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data).toEqual({
      imported: 6,
      updated: 0,
      total: 6,
      autoHidden: 4,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });

    let detail = await getAdminDetail(pollId);
    const hiddenBgmids = detail.options
      .filter((o: { hidden: boolean }) => o.hidden)
      .map((o: { bgmid: number }) => o.bgmid)
      .sort();
    expect(hiddenBgmids).toEqual([730002, 730003, 730005, 730006]);

    // 管理员手动把美国 TV 取消隐藏、把日本 TV 隐藏。
    const optionA = detail.options.find((o: { bgmid: number }) => o.bgmid === 730001);
    const optionB = detail.options.find((o: { bgmid: number }) => o.bgmid === 730002);
    await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [optionA.id], hidden: true });
    await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [optionB.id], hidden: false });

    mockImportSearch(main);
    const second = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(second.status).toBe(200);
    expect(second.body.data).toEqual({
      imported: 0,
      updated: 6,
      total: 6,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });
    detail = await getAdminDetail(pollId);
    expect(
      detail.options.find((o: { bgmid: number }) => o.bgmid === 730001).hidden
    ).toBe(true);
    expect(
      detail.options.find((o: { bgmid: number }) => o.bgmid === 730002).hidden
    ).toBe(false);

    // 关闭开关后，新期次全部保持可见。
    const freshPollId = await createPoll({ title: "未预隐藏测试" });
    mockImportSearch(main);
    const unchecked = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({
        pollId: freshPollId,
        year: 2027,
        month: 1,
        autoHideNonJapanTvWeb: false,
      });
    expect(unchecked.status, JSON.stringify(unchecked.body)).toBe(200);
    expect(unchecked.body.data).toEqual({
      imported: 6,
      updated: 0,
      total: 6,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });
    const freshDetail = await getAdminDetail(freshPollId);
    expect(
      freshDetail.options.filter((o: { hidden: boolean }) => o.hidden)
    ).toHaveLength(0);
  });

  it("Bangumi 每页固定返回 20 条时仍按实际条数翻页并拉齐 65 部", async () => {
    const pollId = await createPoll();
    const buildPage = (start: number, count: number) =>
      Array.from({ length: count }, (_, index) =>
        rawSubject(710000 + start + index, {
          name_cn: `分页番${start + index}`,
          air_date: "2027-01-15",
        }),
      );
    mockSearch
      .mockResolvedValueOnce({ total: 65, data: buildPage(1, 20) } as never)
      .mockResolvedValueOnce({ total: 65, data: buildPage(21, 20) } as never)
      .mockResolvedValueOnce({ total: 65, data: buildPage(41, 20) } as never)
      .mockResolvedValueOnce({ total: 65, data: buildPage(61, 5) } as never)
      .mockResolvedValueOnce(EMPTY_SEARCH as never);

    const res = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toEqual({
      imported: 65,
      updated: 0,
      total: 65,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });
    expect(mockSearch).toHaveBeenCalledTimes(5);
    const mainCalls = mockSearch.mock.calls.filter(
      ([options]) => options.filter.air_date?.[0] === ">=2027-01-01"
    );
    expect(mainCalls.map(([options]) => options.offset)).toEqual([
      0, 20, 40, 60,
    ]);
    expect(mainCalls.map(([options]) => options.limit)).toEqual([
      20, 20, 20, 20,
    ]);

    const detail = await getAdminDetail(pollId);
    expect(detail.options).toHaveLength(65);
    expect(detail.options[0].bgmid).toBe(710001);
    expect(detail.options[64].bgmid).toBe(710065);
  });

  it("重复导入会重排 sortOrder，手工候选不会与本季条目冲突", async () => {
    const pollId = await createPoll();
    mockImportSearch({
      total: 2,
      data: [
        rawSubject(710101, { air_date: "2027-01-05" }),
        rawSubject(710102, { air_date: "2027-01-06" }),
      ],
    });
    const first = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(first.status).toBe(200);

    await addOptionByApi(pollId, 710103, { air_date: "2027-02-01" });

    mockImportSearch({
      total: 4,
      data: [
        rawSubject(710104, { air_date: "2027-01-07" }),
        rawSubject(710102, { air_date: "2027-01-06" }),
        rawSubject(710101, { air_date: "2027-01-05" }),
        rawSubject(710105, { air_date: "2027-01-08" }),
      ],
    });
    const reImport = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(reImport.status).toBe(200);
    expect(reImport.body.data).toEqual({
      imported: 2,
      updated: 2,
      total: 4,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });

    const detail = await getAdminDetail(pollId);
    expect(detail.options.map((option: { bgmid: number }) => option.bgmid)).toEqual([
      710101, 710102, 710104, 710105, 710103,
    ]);
    expect(detail.options.map((option: { sortOrder: number }) => option.sortOrder)).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it("重复导入刷新元数据但保留管理员隐藏状态，单部添加可刷新并取消隐藏", async () => {
    const pollId = await createPoll();
    mockImportSearch({
      total: 2,
      data: [
        rawSubject(900201, { name_cn: "旧标题甲", air_date: "2027-01-10" }),
        rawSubject(900202, { name_cn: "旧标题乙", air_date: "2027-02-10" }),
      ],
    });
    const firstImport = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(firstImport.body.data).toEqual({
      imported: 2,
      updated: 0,
      total: 2,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });

    const before = await getAdminDetail(pollId);
    const optionA = before.options.find((o: { bgmid: number }) => o.bgmid === 900201);
    const optionB = before.options.find((o: { bgmid: number }) => o.bgmid === 900202);

    const hideRes = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [optionA.id], hidden: true });
    expect(hideRes.status).toBe(200);
    expect(hideRes.body.data.updated).toBe(1);

    mockImportSearch({
      total: 2,
      data: [
        rawSubject(900201, {
          name_cn: "新标题甲",
          air_date: "2027-01-11",
          tags: [{ name: "热血", count: 50 }],
          summary: "刷新简介",
          platform: "WEB",
        }),
        rawSubject(900202, {
          name_cn: "新标题乙",
          air_date: "2027-02-11",
        }),
      ],
    });
    const reImport = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(reImport.status).toBe(200);
    expect(reImport.body.data).toEqual({
      imported: 0,
      updated: 2,
      total: 2,
      autoHidden: 0,
      earlyPremiereCount: 0,
      skippedR18: 0,
    });

    const after = await getAdminDetail(pollId);
    const refreshedA = after.options.find((o: { bgmid: number }) => o.bgmid === 900201);
    expect(refreshedA.title).toBe("新标题甲");
    expect(refreshedA.hidden).toBe(true);
    expect(refreshedA.tags).toEqual(["热血"]);
    expect(refreshedA.summary).toBe("刷新简介");
    expect(refreshedA.platform).toBe("WEB");
    expect(refreshedA.airDate).toBe("2027-01-11");
    expect(refreshedA.id).toBe(optionA.id);

    const publicDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(publicDetail.body.data.options.map((o: { bgmid: number }) => o.bgmid)).toEqual([
      900202,
    ]);

    mockGetSubject.mockResolvedValueOnce(
      rawSubject(900201, { name_cn: "单部刷新标题" }) as never,
    );
    const addExisting = await request
      .post("/v2/admin/vote/add-option")
      .set(auth(admin.token))
      .send({ pollId, bgmid: 900201 });
    expect(addExisting.status).toBe(200);
    expect(addExisting.body.data).toEqual({ id: optionA.id, existed: true });
    const afterAddExisting = await getAdminDetail(pollId);
    const unhiddenA = afterAddExisting.options.find(
      (o: { id: number }) => o.id === optionA.id,
    );
    expect(unhiddenA.hidden).toBe(false);
    expect(unhiddenA.title).toBe("单部刷新标题");

    const newId = await addOptionByApi(pollId, 900203, {
      name_cn: "新增候选",
      air_date: "2027-03-01",
    });
    const afterAddNew = await getAdminDetail(pollId);
    const added = afterAddNew.options.find((o: { id: number }) => o.id === newId);
    expect(added.bgmid).toBe(900203);
    expect(added.hidden).toBe(false);
    expect(added.sortOrder).toBe(3);

    const publicAfter = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(publicAfter.body.data.options).toHaveLength(3);
    expect(optionB.id).toBe(optionB.id);
  });

  it("自定义作品可创建编辑，前台透传外部封面并展示管理员备注", async () => {
    const pollId = await createPoll();
    const createRes = await request
      .post("/v2/admin/vote/option/create-custom")
      .set(auth(admin.token))
      .send({
        pollId,
        title: "自定义作品",
        originalTitle: "Custom Work",
        poster: "https://example.com/custom.jpg",
        airDate: "2027-01",
        platform: "WEB",
        tags: ["原创", "奇幻"],
        summary: "自定义简介",
        adminNote: "网飞 1 月先行",
      });
    expect(createRes.status, JSON.stringify(createRes.body)).toBe(200);
    const customId = createRes.body.data.id as number;

    let detail = await getAdminDetail(pollId);
    const custom = detail.options.find((o: { id: number }) => o.id === customId);
    expect(custom.bgmid).toBeNull();
    expect(custom.title).toBe("自定义作品");
    expect(custom.airDate).toBe("2027-01-01");
    expect(custom.poster).toBe("https://example.com/custom.jpg");
    expect(custom.adminNote).toBe("网飞 1 月先行");
    expect(custom.tags).toEqual(["原创", "奇幻"]);

    const updateRes = await request
      .post("/v2/admin/vote/option/update")
      .set(auth(admin.token))
      .send({
        pollId,
        optionId: customId,
        title: "自定义作品（修订）",
        poster: "",
        adminNote: "分割两季度",
        summary: "新简介",
      });
    expect(updateRes.status, JSON.stringify(updateRes.body)).toBe(200);
    detail = await getAdminDetail(pollId);
    const updated = detail.options.find((o: { id: number }) => o.id === customId);
    expect(updated.title).toBe("自定义作品（修订）");
    expect(updated.poster).toBeNull();
    expect(updated.adminNote).toBe("分割两季度");
    expect(updated.summary).toBe("新简介");

    // 导入 Bangumi 时不得删除自定义作品，也不覆盖管理员备注。
    mockImportSearch({
      total: 1,
      data: [rawSubject(750001, { name_cn: "导入番", air_date: "2027-01-05" })],
    });
    const firstImport = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(firstImport.status, JSON.stringify(firstImport.body)).toBe(200);

    await request
      .post("/v2/admin/vote/option/update")
      .set(auth(admin.token))
      .send({
        pollId,
        optionId: customId,
        adminNote: "保留备注",
      });
    const importedOption = (await getAdminDetail(pollId)).options.find(
      (o: { bgmid: number | null }) => o.bgmid === 750001
    );
    await request
      .post("/v2/admin/vote/option/update")
      .set(auth(admin.token))
      .send({
        pollId,
        optionId: importedOption!.id,
        adminNote: "导入番的管理员说明",
      });
    await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [importedOption!.id], hidden: true });

    mockImportSearch({
      total: 1,
      data: [
        rawSubject(750001, {
          name_cn: "导入番（新标题）",
          air_date: "2027-01-06",
        }),
      ],
    });
    const secondImport = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(secondImport.status).toBe(200);
    detail = await getAdminDetail(pollId);
    const stillCustom = detail.options.find((o: { id: number }) => o.id === customId);
    expect(stillCustom).toBeTruthy();
    expect(stillCustom.adminNote).toBe("保留备注");
    const refreshed = detail.options.find(
      (o: { bgmid: number | null }) => o.bgmid === 750001
    );
    expect(refreshed.title).toBe("导入番（新标题）");
    expect(refreshed.adminNote).toBe("导入番的管理员说明");
    expect(refreshed.hidden).toBe(true);

    const publicDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(publicDetail.status).toBe(200);
    const publicCustom = publicDetail.body.data.options.find(
      (o: { bgmid: number | null }) => o.bgmid === null
    );
    expect(publicCustom.adminNote).toBe("保留备注");
    expect(publicCustom.poster).toBeNull();
  });

  it("导入与添加失败时返回 503，非法 Bangumi 数据返回 400", async () => {
    const pollId = await createPoll();
    mockSearch.mockRejectedValueOnce(new Error("network"));
    const failedImport = await request
      .post("/v2/admin/vote/import-bangumi")
      .set(auth(admin.token))
      .send({ pollId, year: 2027, month: 1 });
    expect(failedImport.status).toBe(503);

    mockGetSubject.mockRejectedValueOnce(new Error("network"));
    const failedAdd = await request
      .post("/v2/admin/vote/add-option")
      .set(auth(admin.token))
      .send({ pollId, bgmid: 900301 });
    expect(failedAdd.status).toBe(503);

    mockGetSubject.mockResolvedValueOnce({ id: 0 } as never);
    const invalidAdd = await request
      .post("/v2/admin/vote/add-option")
      .set(auth(admin.token))
      .send({ pollId, bgmid: 900302 });
    expect(invalidAdd.status).toBe(400);

    mockGetSubject.mockResolvedValueOnce(
      rawSubject(699329, {
        name_cn: "カラダにイイ男",
        tags: [
          { name: "里番", count: 4 },
          { name: "漫画改", count: 2 },
          { name: "日本", count: 1 },
        ],
      }) as never
    );
    const r18Add = await request
      .post("/v2/admin/vote/add-option")
      .set(auth(admin.token))
      .send({ pollId, bgmid: 699329 });
    expect(r18Add.status).toBe(400);
    expect(r18Add.body.message).toContain("里番");
  });

  it("批量显示/隐藏、跨期校验与候选移除确认", async () => {
    const pollId = await createPoll();
    const otherPollId = await createPoll({ title: "另一期" });
    const opt1 = await addOptionByApi(pollId, 900401);
    const opt2 = await addOptionByApi(pollId, 900402);
    const opt3 = await addOptionByApi(pollId, 900403);
    const otherOpt = await addOptionByApi(otherPollId, 900404);

    const hideBoth = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [opt1, opt2], hidden: true });
    expect(hideBoth.status).toBe(200);
    expect(hideBoth.body.data.updated).toBe(2);
    let detail = await getAdminDetail(pollId);
    expect(
      detail.options.filter((o: { hidden: boolean }) => o.hidden).map((o: { id: number }) => o.id),
    ).toEqual([opt1, opt2]);

    const showOne = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [opt1], hidden: false });
    expect(showOne.status).toBe(200);
    const showSecond = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [opt2], hidden: false });
    expect(showSecond.status).toBe(200);
    detail = await getAdminDetail(pollId);
    expect(detail.options.find((o: { id: number }) => o.id === opt1).hidden).toBe(false);
    expect(detail.options.find((o: { id: number }) => o.id === opt2).hidden).toBe(false);

    const crossPoll = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [otherOpt], hidden: true });
    expect(crossPoll.status).toBe(404);

    const emptyBatch = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [], hidden: true });
    expect(emptyBatch.status).toBe(400);

    const removeNoVotes = await request
      .post("/v2/admin/vote/option/remove")
      .set(auth(admin.token))
      .send({ pollId, optionId: opt3 });
    expect(removeNoVotes.status).toBe(200);
    expect(removeNoVotes.body.data).toEqual({ removed: true, deletedChoices: 0 });

    const voteRes = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [opt2],
      remark: "保留我的备注",
    });
    expect(voteRes.status).toBe(200);

    const removeWithVotes = await request
      .post("/v2/admin/vote/option/remove")
      .set(auth(admin.token))
      .send({ pollId, optionId: opt2 });
    expect(removeWithVotes.status).toBe(409);
    expect(removeWithVotes.body.message).toContain("票");

    const forceRemove = await request
      .post("/v2/admin/vote/option/remove")
      .set(auth(admin.token))
      .send({ pollId, optionId: opt2, force: true });
    expect(forceRemove.status).toBe(200);
    expect(forceRemove.body.data).toEqual({ removed: true, deletedChoices: 1 });

    const afterRemove = await getAdminDetail(pollId);
    expect(afterRemove.options.map((o: { id: number }) => o.id)).toEqual([opt1]);
    expect(afterRemove.ballots[0].optionIds).toEqual([]);

    const missingRemove = await request
      .post("/v2/admin/vote/option/remove")
      .set(auth(admin.token))
      .send({ pollId, optionId: 99999999 });
    expect(missingRemove.status).toBe(404);
  });
});

describe("公开读取、投票、改票与实时统计", () => {
  async function prepareOpenPoll() {
    const pollId = await createPoll({
      maxVotes: 2,
      plannedCount: 2,
      description: "规则说明",
    });
    const optA = await addOptionByApi(pollId, 910001, {
      name_cn: "甲番",
      air_date: "2027-01-01",
    });
    const optB = await addOptionByApi(pollId, 910002, {
      name_cn: "乙番",
      air_date: "2027-01-02",
    });
    const optC = await addOptionByApi(pollId, 910003, {
      name_cn: "丙番",
      air_date: "2027-01-03",
    });
    return { pollId, optA, optB, optC };
  }

  it("游客与用户读取 active/list/detail 的字段与实时票数", async () => {
    const { pollId, optA, optB } = await prepareOpenPoll();

    const active = await request.get("/v2/vote/active");
    expect(active.status).toBe(200);
    expect(active.body.data).toMatchObject({
      id: pollId,
      title: "2027年1月冬季新番收录投票",
      seasonYear: 2027,
      seasonMonth: 1,
      phase: "open",
      maxVotes: 2,
      plannedCount: 2,
      totalVoters: null,
      optionCount: 3,
      userVotedCount: 0,
      showOnHome: true,
      showOnIndex: true,
    });
    expect(active.body.data.posters).toHaveLength(3);
    expect(active.body.data.posters[0]).toContain("910001");

    const guestDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(guestDetail.status).toBe(200);
    expect(guestDetail.body.data.poll.guideLinks).toHaveLength(2);
    expect(guestDetail.body.data.poll.description).toBe("规则说明");
    expect(guestDetail.body.data.myOptionIds).toEqual([]);
    expect(guestDetail.body.data.myRemark).toBe("");
    expect(guestDetail.body.data.options).toHaveLength(3);
    expect(guestDetail.body.data.options[0]).toMatchObject({
      id: optA,
      title: "甲番",
      voteCount: 0,
      tags: ["科幻", "冒险"],
      platform: "TV",
    });

    const submitted = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optA],
      remark: "游客也能看到实时票数",
    });
    expect(submitted.status).toBe(200);

    const guestAfter = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(guestAfter.body.data.totalVoters).toBeNull();
    expect(
      guestAfter.body.data.options.find((o: { id: number }) => o.id === optA).voteCount,
    ).toBe(1);
    expect(guestAfter.body.data.myOptionIds).toEqual([]);

    const userActive = await request
      .get("/v2/vote/active")
      .set(auth(user1.token));
    expect(userActive.body.data.userVotedCount).toBe(1);

    const list = await request.get("/v2/vote/list");
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      id: pollId,
      status: "open",
      phase: "open",
      optionCount: 3,
      totalVoters: null,
    });

    const badId = await request.get("/v2/vote/detail?id=abc");
    expect(badId.status).toBe(400);
    const missingId = await request.get("/v2/vote/detail?id=99999999");
    expect(missingId.status).toBe(404);
  });

  it("登录投票、改票保留/清空备注并实时更新计数", async () => {
    const { pollId, optA, optB, optC } = await prepareOpenPoll();

    const noOptions = await submitVoteApi(user1.token, { pollId, optionIds: [] });
    expect(noOptions.status).toBe(400);
    expect(noOptions.body.message).toContain("至少选择");

    const overMax = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optA, optB, optC],
    });
    expect(overMax.status).toBe(400);
    expect(overMax.body.message).toContain("最多");

    const foreign = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [99999999],
    });
    expect(foreign.status).toBe(400);

    const longRemark = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optA],
      remark: "字".repeat(501),
    });
    expect(longRemark.status).toBe(400);

    const first = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optA, optA, optB],
      remark: "  第一版备注  ",
    });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data.myOptionIds).toEqual([optA, optB]);
    expect(first.body.data.myRemark).toBe("第一版备注");
    expect(first.body.data.totalVoters).toBeNull();
    expect(first.body.data.voteCounts[optA]).toBe(1);
    expect(first.body.data.voteCounts[optB]).toBe(1);
    expect(first.body.data.voteCounts[optC]).toBeUndefined();

    const detail1 = await request
      .get(`/v2/vote/detail?id=${pollId}`)
      .set(auth(user1.token));
    expect(detail1.body.data.myOptionIds.sort()).toEqual([optA, optB].sort());
    expect(detail1.body.data.myRemark).toBe("第一版备注");
    expect(detail1.body.data.totalVoters).toBeNull();

    const modifyKeepRemark = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optB],
    });
    expect(modifyKeepRemark.status).toBe(200);
    expect(modifyKeepRemark.body.data.myOptionIds).toEqual([optB]);
    expect(modifyKeepRemark.body.data.myRemark).toBe("第一版备注");
    expect(modifyKeepRemark.body.data.voteCounts[optA]).toBeUndefined();
    expect(modifyKeepRemark.body.data.voteCounts[optB]).toBe(1);
    expect(modifyKeepRemark.body.data.totalVoters).toBeNull();

    const clearRemark = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optB, optC],
      remark: "",
    });
    expect(clearRemark.status).toBe(200);
    expect(clearRemark.body.data.myRemark).toBe("");
    expect(clearRemark.body.data.voteCounts[optC]).toBe(1);

    const secondUser = await submitVoteApi(user2.token, {
      pollId,
      optionIds: [optB],
      remark: "  用户2的备注  ",
    });
    expect(secondUser.status).toBe(200);
    expect(secondUser.body.data.totalVoters).toBeNull();
    expect(secondUser.body.data.voteCounts[optB]).toBe(2);
    expect(secondUser.body.data.voteCounts[optC]).toBe(1);

    const publicDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(publicDetail.body.data.totalVoters).toBeNull();
    expect(
      publicDetail.body.data.options.find((o: { id: number }) => o.id === optB).voteCount,
    ).toBe(2);

    const adminDetail = await getAdminDetail(pollId);
    expect(adminDetail.totalVoters).toBe(2);
    expect(adminDetail.options.find((o: { id: number }) => o.id === optB).voteCount).toBe(2);
    expect(adminDetail.ballots).toHaveLength(2);
    const ballot1 = adminDetail.ballots.find(
      (b: { userId: number }) => b.userId === user1.id,
    );
    expect(ballot1).toMatchObject({
      userName: user1.name,
      optionCount: 2,
      remark: "",
      avatarUrl: null,
    });
    expect(ballot1.optionIds.sort()).toEqual([optB, optC].sort());
    expect(typeof ballot1.updatedAt).toBe("string");
    const ballot2 = adminDetail.ballots.find(
      (b: { userId: number }) => b.userId === user2.id,
    );
    expect(ballot2.remark).toBe("用户2的备注");
    expect(ballot2.optionCount).toBe(1);

    const adminList = await request
      .get("/v2/admin/vote/list")
      .set(auth(admin.token));
    expect(adminList.body.data[0].totalVoters).toBe(2);
    expect(adminList.body.data[0].visibleOptionCount).toBe(3);
  });

  it("公开接口只返回自己的备注，完整备注列表仅管理员可见", async () => {
    const { pollId, optA, optB } = await prepareOpenPoll();
    const first = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optA],
      remark: "甲的私密备注",
    });
    expect(first.status).toBe(200);
    expect(first.body.data.myRemark).toBe("甲的私密备注");
    expect(JSON.stringify(first.body.data)).not.toContain("乙的私密备注");

    const second = await submitVoteApi(user2.token, {
      pollId,
      optionIds: [optB],
      remark: "乙的私密备注",
    });
    expect(second.status).toBe(200);
    expect(JSON.stringify(second.body.data)).not.toContain("甲的私密备注");

    const guestDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(guestDetail.status).toBe(200);
    expect(guestDetail.body.data.myRemark).toBe("");
    expect(JSON.stringify(guestDetail.body.data)).not.toContain("甲的私密备注");
    expect(JSON.stringify(guestDetail.body.data)).not.toContain("乙的私密备注");

    const userDetail = await request
      .get(`/v2/vote/detail?id=${pollId}`)
      .set(auth(user1.token));
    expect(userDetail.body.data.myRemark).toBe("甲的私密备注");
    expect(JSON.stringify(userDetail.body.data)).not.toContain("乙的私密备注");

    const active = await request.get("/v2/vote/active");
    const list = await request.get("/v2/vote/list");
    expect(JSON.stringify(active.body.data)).not.toContain("私密备注");
    expect(JSON.stringify(list.body.data)).not.toContain("私密备注");

    const adminDetail = await getAdminDetail(pollId);
    const remarks = adminDetail.ballots
      .map((b: { remark: string }) => b.remark)
      .sort();
    expect(remarks).toEqual(["乙的私密备注", "甲的私密备注"].sort());
  });

  it("隐藏候选不可被投票且不出现在公开详情", async () => {
    const { pollId, optA, optB, optC } = await prepareOpenPoll();
    const hide = await request
      .post("/v2/admin/vote/option/visibility")
      .set(auth(admin.token))
      .send({ pollId, optionIds: [optB], hidden: true });
    expect(hide.status).toBe(200);

    const publicDetail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(publicDetail.body.data.options.map((o: { id: number }) => o.id)).toEqual([
      optA,
      optC,
    ]);

    const hiddenSubmit = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optB],
    });
    expect(hiddenSubmit.status).toBe(400);
    expect(hiddenSubmit.body.message).toContain("候选");
  });

  it("未开始、已截止、草稿及不存在的期次拒绝提交", async () => {
    const upcomingId = await createPoll({
      status: "open",
      startTime: dateIso(DAY),
      endTime: dateIso(7 * DAY),
    });
    const upcomingOpt = await addOptionByApi(upcomingId, 920001);
    const upcomingRes = await submitVoteApi(user1.token, {
      pollId: upcomingId,
      optionIds: [upcomingOpt],
    });
    expect(upcomingRes.status).toBe(400);
    expect(upcomingRes.body.message).toContain("尚未开始");

    const expiredId = await createPoll({
      status: "open",
      startTime: dateIso(-7 * DAY),
      endTime: dateIso(-DAY),
    });
    const expiredOpt = await addOptionByApi(expiredId, 920002);
    const expiredRes = await submitVoteApi(user1.token, {
      pollId: expiredId,
      optionIds: [expiredOpt],
    });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.message).toContain("已截止");

    const closedId = await createPoll({
      status: "closed",
      startTime: dateIso(-DAY),
      endTime: dateIso(DAY),
    });
    const closedOpt = await addOptionByApi(closedId, 920003);
    const closedRes = await submitVoteApi(user1.token, {
      pollId: closedId,
      optionIds: [closedOpt],
    });
    expect(closedRes.status).toBe(400);
    expect(closedRes.body.message).toContain("已截止");

    const draftId = await createPoll({ status: "draft" });
    const draftOpt = await addOptionByApi(draftId, 920004);
    const draftRes = await submitVoteApi(user1.token, {
      pollId: draftId,
      optionIds: [draftOpt],
    });
    expect(draftRes.status).toBe(400);
    expect(draftRes.body.message).toContain("尚未开放");

    const missingRes = await submitVoteApi(user1.token, {
      pollId: 99999999,
      optionIds: [1],
    });
    expect(missingRes.status).toBe(404);
  });

  it("active 期次优先级为进行中 > 即将开始 > 最近截止，list 按期次倒序且排除草稿", async () => {
    const closedId = await createPoll({
      title: "已截止一期",
      status: "open",
      startTime: dateIso(-10 * DAY),
      endTime: dateIso(-2 * DAY),
    });
    const upcomingId = await createPoll({
      title: "即将开始一期",
      status: "open",
      startTime: dateIso(2 * DAY),
      endTime: dateIso(4 * DAY),
    });
    const openId = await createPoll({
      title: "进行中一期",
      status: "open",
      startTime: dateIso(-1 * DAY),
      endTime: dateIso(5 * DAY),
    });
    const draftId = await createPoll({
      title: "草稿一期",
      status: "draft",
      startTime: dateIso(3 * DAY),
      endTime: dateIso(6 * DAY),
    });

    let active = await request.get("/v2/vote/active");
    expect(active.body.data.id).toBe(openId);
    expect(active.body.data.phase).toBe("open");

    await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        id: openId,
        title: "进行中一期",
        seasonYear: 2027,
        seasonMonth: 1,
        startTime: dateIso(-1 * DAY),
        endTime: dateIso(5 * DAY),
        status: "closed",
      });

    active = await request.get("/v2/vote/active");
    expect(active.body.data.id).toBe(upcomingId);
    expect(active.body.data.phase).toBe("upcoming");

    await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        id: upcomingId,
        title: "即将开始一期",
        seasonYear: 2027,
        seasonMonth: 1,
        startTime: dateIso(2 * DAY),
        endTime: dateIso(4 * DAY),
        status: "closed",
      });

    active = await request.get("/v2/vote/active");
    expect(active.body.data.id).toBe(openId);
    expect(active.body.data.phase).toBe("closed");

    const list = await request.get("/v2/vote/list");
    const listIds = list.body.data.map((p: { id: number }) => p.id);
    expect(listIds).not.toContain(draftId);
    expect(listIds).toEqual([upcomingId, openId, closedId]);
    const phases = new Map(
      list.body.data.map((p: { id: number; phase: string }) => [p.id, p.phase]),
    );
    expect(phases.get(closedId)).toBe("closed");
    expect(phases.get(upcomingId)).toBe("closed");
    expect(phases.get(openId)).toBe("closed");
  });

  it("同一用户并发重复提交不会出现 500，最终计数正确", async () => {
    const { pollId, optA, optB } = await prepareOpenPoll();
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        submitVoteApi(user1.token, {
          pollId,
          optionIds: [optA, optB],
          remark: "并发提交",
        }),
      ),
    );
    for (const result of results) {
      expect(result.status, JSON.stringify(result.body)).toBe(200);
    }
    const detail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(detail.body.data.totalVoters).toBeNull();
    expect(
      detail.body.data.options.find((o: { id: number }) => o.id === optA).voteCount,
    ).toBe(1);
    expect(
      detail.body.data.options.find((o: { id: number }) => o.id === optB).voteCount,
    ).toBe(1);
  });

  it("多用户并发投票全部成功且票数实时汇总", async () => {
    const { pollId, optA, optB, optC } = await prepareOpenPoll();
    const payloads = [
      [optA],
      [optA, optB],
      [optB, optC],
      [optA, optC],
    ];
    const results = await Promise.all(
      users.map((user, index) =>
        submitVoteApi(user.token, {
          pollId,
          optionIds: payloads[index],
          remark: `并发用户${index + 1}`,
        }),
      ),
    );
    for (const result of results) {
      expect(result.status, JSON.stringify(result.body)).toBe(200);
    }
    const detail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(detail.body.data.totalVoters).toBeNull();
    const counts = Object.fromEntries(
      detail.body.data.options.map((o: { id: number; voteCount: number }) => [
        o.id,
        o.voteCount,
      ]),
    );
    expect(counts[optA]).toBe(3);
    expect(counts[optB]).toBe(2);
    expect(counts[optC]).toBe(2);
    const adminDetail = await getAdminDetail(pollId);
    expect(adminDetail.ballots).toHaveLength(4);
    expect(new Set(adminDetail.ballots.map((b: { remark: string }) => b.remark)).size).toBe(4);
  });
});

describe("实时公开投票量开关", () => {
  async function prepareHiddenPoll() {
    const pollId = await createPoll({ showLiveVotes: false });
    const optA = await addOptionByApi(pollId, 930001, {
      name_cn: "隐番甲",
      air_date: "2027-01-01",
    });
    const optB = await addOptionByApi(pollId, 930002, {
      name_cn: "隐番乙",
      air_date: "2027-01-02",
    });
    const submitted = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optA],
      remark: "关闭实时票数时的备注",
    });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    return { pollId, optA, optB, submitted };
  }

  it("关闭时公开 detail/active/list 与提交响应不泄露票数和人数，管理员始终完整", async () => {
    const { pollId, optA, submitted } = await prepareHiddenPoll();

    expect(submitted.body.data.showLiveVotes).toBe(false);
    expect(submitted.body.data.totalVoters).toBeNull();
    expect(submitted.body.data.voteCounts).toBeNull();

    const detail = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.showLiveVotes).toBe(false);
    expect(detail.body.data.poll.showLiveVotes).toBe(false);
    expect(detail.body.data.totalVoters).toBeNull();
    expect(detail.body.data.options).toHaveLength(2);
    for (const option of detail.body.data.options) {
      expect(option.voteCount).toBeNull();
    }

    const active = await request.get("/v2/vote/active");
    expect(active.status).toBe(200);
    expect(active.body.data.id).toBe(pollId);
    expect(active.body.data.showLiveVotes).toBe(false);
    expect(active.body.data.totalVoters).toBeNull();

    const list = await request.get("/v2/vote/list");
    expect(list.body.data[0]).toMatchObject({
      id: pollId,
      totalVoters: null,
      showLiveVotes: false,
    });

    const adminDetail = await getAdminDetail(pollId);
    expect(adminDetail.poll.showLiveVotes).toBe(false);
    expect(adminDetail.totalVoters).toBe(1);
    expect(
      adminDetail.options.find((o: { id: number }) => o.id === optA).voteCount,
    ).toBe(1);
    expect(adminDetail.ballots[0].remark).toBe("关闭实时票数时的备注");

    const adminList = await request
      .get("/v2/admin/vote/list")
      .set(auth(admin.token));
    expect(adminList.body.data[0].showLiveVotes).toBe(false);
    expect(adminList.body.data[0].totalVoters).toBe(1);
  });

  it("动态开启立即公开实时票数，关闭后截止自动恢复完整排行", async () => {
    const { pollId, optA, optB } = await prepareHiddenPoll();
    const adminDetail = await getAdminDetail(pollId);
    const base = {
      id: pollId,
      title: adminDetail.poll.title,
      seasonYear: adminDetail.poll.seasonYear,
      seasonMonth: adminDetail.poll.seasonMonth,
      startTime: adminDetail.poll.startTime,
      endTime: adminDetail.poll.endTime,
      status: "open" as const,
    };

    const enable = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, showLiveVotes: true });
    expect(enable.status).toBe(200);

    const visible = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(visible.body.data.showLiveVotes).toBe(true);
    expect(visible.body.data.totalVoters).toBeNull();
    expect(
      visible.body.data.options.find((o: { id: number }) => o.id === optA).voteCount,
    ).toBe(1);
    expect(
      visible.body.data.options.find((o: { id: number }) => o.id === optB).voteCount,
    ).toBe(0);

    await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, showLiveVotes: false });
    const hidden = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(hidden.body.data.totalVoters).toBeNull();
    expect(
      hidden.body.data.options.find((o: { id: number }) => o.id === optA).voteCount,
    ).toBeNull();

    const close = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({ ...base, status: "closed", showLiveVotes: false });
    expect(close.status).toBe(200);

    const closed = await request.get(`/v2/vote/detail?id=${pollId}`);
    expect(closed.body.data.poll.phase).toBe("closed");
    expect(closed.body.data.totalVoters).toBeNull();
    expect(
      closed.body.data.options.find((o: { id: number }) => o.id === optA).voteCount,
    ).toBe(1);
    expect(
      closed.body.data.options.find((o: { id: number }) => o.id === optB).voteCount,
    ).toBe(0);

    const closedActive = await request.get("/v2/vote/active");
    expect(closedActive.body.data.phase).toBe("closed");
    expect(closedActive.body.data.totalVoters).toBeNull();

    const closedSubmit = await submitVoteApi(user1.token, {
      pollId,
      optionIds: [optB],
    });
    expect(closedSubmit.status).toBe(400);
    expect(closedSubmit.body.message).toContain("已截止");
  });

  it("模板复制沿用关闭的实时公开投票量配置", async () => {
    const pollId = await createPoll({ showLiveVotes: false });
    const cloneRes = await request
      .post("/v2/admin/vote/save")
      .set(auth(admin.token))
      .send({
        cloneFromPollId: pollId,
        title: "2027年4月春季新番收录投票",
        seasonYear: 2027,
        seasonMonth: 4,
        startTime: dateIso(10 * DAY),
        endTime: dateIso(17 * DAY),
      });
    expect(cloneRes.status).toBe(200);
    const clone = await getAdminDetail(cloneRes.body.data.id);
    expect(clone.poll.showLiveVotes).toBe(false);
  });
});
