import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import { sql } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { updateUserData } from "../../services/v2/user/profile.js";

const request = supertest(app);
const TS = Date.now();
const YEAR = "2094年";

let token: string;
let plainToken: string;
let userID: number;
let createdID: number;

async function cleanup() {
  await db.execute(sql.raw(`DELETE FROM anime WHERE year = '${YEAR}'`));
  if (userID) {
    await db.execute(
      sql.raw(`DELETE FROM admin_audit_log WHERE operator_id = ${userID}`),
    );
  }
}

beforeAll(async () => {
  const plainCode = `ANIME_CRUD_PLAIN_${TS}`;
  const adminCode = `ANIME_CRUD_ADMIN_${TS}`;
  await db.insert(inviteCode).values([
    { code: plainCode, code_creator: 1, expiration_time: null },
    { code: adminCode, code_creator: 1, expiration_time: null },
  ]);

  // 普通用户，用于验证无 admin 权限时 403
  await request.post("/v2/user/register").send({
    email: `anime_plain_${TS}@t.com`,
    password: "PlainTest11",
    name: `anime_plain_${TS}`,
    inviteCode: plainCode,
  });
  const plainLogin = await request.post("/v2/user/login").send({
    account: `anime_plain_${TS}`,
    password: "PlainTest11",
  });
  plainToken = plainLogin.body.data.token.value;

  await request.post("/v2/user/register").send({
    email: `anime_admin_${TS}@t.com`,
    password: "AdminTest11",
    name: `anime_admin_${TS}`,
    inviteCode: adminCode,
  });
  const adminLogin = await request.post("/v2/user/login").send({
    account: `anime_admin_${TS}`,
    password: "AdminTest11",
  });
  token = adminLogin.body.data.token.value;
  userID = adminLogin.body.data.user.id;
  await updateUserData({ permission: { admin: true } }, userID);
  await cleanup();
});

afterAll(cleanup);

describe("POST /v2/admin/anime/create", () => {
  it("未登录 / 非管理员应 403", async () => {
    const noAuth = await request.post("/v2/admin/anime/create").send({});
    expect(noAuth.status).toBe(403);

    const plain = await request
      .post("/v2/admin/anime/create")
      .set("Authorization", plainToken)
      .send({
        year: YEAR,
        type: "1月冬",
        name: "无权限 994000",
        bgmid: "994000",
      });
    expect(plain.status).toBe(403);
  });

  it("缺字段应 400", async () => {
    const res = await request
      .post("/v2/admin/anime/create")
      .set("Authorization", token)
      .send({ year: YEAR, type: "1月冬" });
    expect(res.status).toBe(400);
  });

  it("创建成功, 自动派生 title/nsfw, 并记录审计", async () => {
    const res = await request
      .post("/v2/admin/anime/create")
      .set("Authorization", token)
      .send({
        year: YEAR,
        type: "1月冬",
        name: "接口新建 [NSFW] 994001",
        bgmid: "994001",
      });
    expect(res.status).toBe(200);
    expect(res.body.data.created).toBe(true);
    expect(res.body.data.row.title).toBe("接口新建");
    expect(res.body.data.row.nsfw).toBe(1);
    createdID = res.body.data.row.id;

    const audit = await request
      .get("/v2/admin/audit/list")
      .query({ targetType: "anime", pageSize: 100 })
      .set("Authorization", token);
    expect(audit.status).toBe(200);
    const auditItems = audit.body.data.list as Array<{
      action: string;
      target_id: number | null;
    }>;
    expect(
      auditItems.some(
        (item) => item.action === "create" && item.target_id === createdID,
      ),
    ).toBe(true);
  });

  it("同 year+type+name 幂等, created=false 且返回既有行", async () => {
    const res = await request
      .post("/v2/admin/anime/create")
      .set("Authorization", token)
      .send({
        year: "2094",
        type: "1月冬",
        name: "接口新建 [NSFW] 994001",
        bgmid: "994001",
      });
    expect(res.status).toBe(200);
    expect(res.body.data.created).toBe(false);
    expect(res.body.data.row.id).toBe(createdID);
  });

  it("同 bgmid 不同 key 应 409", async () => {
    const res = await request
      .post("/v2/admin/anime/create")
      .set("Authorization", token)
      .send({
        year: YEAR,
        type: "1月冬",
        name: "改名后的接口新建 994001",
        bgmid: "994001",
      });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain("994001");
  });

  it("传 episode_start 时 manual=1", async () => {
    const res = await request
      .post("/v2/admin/anime/create")
      .set("Authorization", token)
      .send({
        year: YEAR,
        type: "1月冬",
        name: "手动集数接口 994002",
        bgmid: "994002",
        episode_start: 13,
      });
    expect(res.status).toBe(200);
    expect(res.body.data.row.episode_start).toBe(13);
    expect(res.body.data.row.episode_start_manual).toBe(1);
  });
});

describe("POST /v2/admin/anime/derive", () => {
  it("应从目录路径派生字段", async () => {
    const res = await request
      .post("/v2/admin/anime/derive")
      .set("Authorization", token)
      .send({ path: `/${YEAR}/7月夏/派生番剧 [BDRip] 994010` });
    expect(res.status).toBe(200);
    expect(res.body.data.year).toBe(YEAR);
    expect(res.body.data.type).toBe("7月夏");
    expect(res.body.data.name).toBe("派生番剧 [BDRip] 994010");
    expect(res.body.data.bgmid).toBe("994010");
    expect(res.body.data.title).toBe("派生番剧");
  });

  it("非法目录应 400", async () => {
    const res = await request
      .post("/v2/admin/anime/derive")
      .set("Authorization", token)
      .send({ path: "没有年/分类/番剧 123" });
    expect(res.status).toBe(400);
  });
});

describe("删除 / 恢复 / 批量恢复", () => {
  it("删除后列表 deleted=1 可见, 恢复后 deleted=0", async () => {
    const del = await request
      .post("/v2/admin/anime/delete")
      .set("Authorization", token)
      .send({ laID: createdID });
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(1);

    const deletedList = await request
      .get("/v2/admin/anime/list")
      .query({ deleted: 1, search: "接口新建" })
      .set("Authorization", token);
    expect(deletedList.status).toBe(200);
    const deletedItems = deletedList.body.data.list as Array<{ id: number }>;
    expect(deletedItems.some((row) => row.id === createdID)).toBe(true);

    const restore = await request
      .post("/v2/admin/anime/restore")
      .set("Authorization", token)
      .send({ laID: createdID });
    expect(restore.status).toBe(200);
    expect(restore.body.data.deleted).toBe(0);
  });

  it("批量恢复并报告不存在 / 无需恢复", async () => {
    const created: number[] = [];
    for (const suffix of ["994020", "994021"]) {
      const res = await request
        .post("/v2/admin/anime/create")
        .set("Authorization", token)
        .send({
          year: YEAR,
          type: "1月冬",
          name: `批量恢复接口 ${suffix}`,
          bgmid: suffix,
        });
      created.push(res.body.data.row.id);
      await request
        .post("/v2/admin/anime/delete")
        .set("Authorization", token)
        .send({ laID: res.body.data.row.id });
    }

    const res = await request
      .post("/v2/admin/anime/batch-restore")
      .set("Authorization", token)
      .send({ laIDs: [...created, 999999] });
    expect(res.status).toBe(200);
    expect(res.body.data.restored).toHaveLength(2);
    expect(res.body.data.missing).toEqual([999999]);
    expect(res.body.data.unchanged).toEqual([]);
  });
});
