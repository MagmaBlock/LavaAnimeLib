import { describe, it, expect, beforeAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { updateUserData } from "../../services/v2/user/profile.js";
import { setSiteSetting } from "../../services/v2/site/setting.js";

const request = supertest(app);
const TS = Date.now();

// 模拟将来弹幕设置使用的私有 key；公开读取接口不应按名字放行任何非白名单 key。
const PRIVATE_KEY = "danmakuSettings";
const PRIVATE_VALUE = {
  appId: "test-app-id",
  appSecret: "dandanplay-app-secret-9f3c",
  baseUrl: "https://api.dandanplay.net",
};

let plainToken: string;
let adminToken: string;

beforeAll(async () => {
  const plainCode = `SITE_PLAIN_${TS}`;
  const adminCode = `SITE_ADMIN_${TS}`;
  await db.insert(inviteCode).values([
    { code: plainCode, code_creator: 1, expiration_time: null },
    { code: adminCode, code_creator: 1, expiration_time: null },
  ]);

  await request.post("/v2/user/register").send({
    email: `site_plain_${TS}@t.com`,
    password: "SitePlain11",
    name: `site_plain_${TS}`,
    inviteCode: plainCode,
  });
  const plainLogin = await request.post("/v2/user/login").send({
    account: `site_plain_${TS}`,
    password: "SitePlain11",
  });
  plainToken = plainLogin.body.data.token.value;

  await request.post("/v2/user/register").send({
    email: `site_admin_${TS}@t.com`,
    password: "SiteAdmin11",
    name: `site_admin_${TS}`,
    inviteCode: adminCode,
  });
  const adminLogin = await request.post("/v2/user/login").send({
    account: `site_admin_${TS}`,
    password: "SiteAdmin11",
  });
  adminToken = adminLogin.body.data.token.value;
  await updateUserData(
    { permission: { admin: true } },
    adminLogin.body.data.user.id,
  );

  await setSiteSetting(PRIVATE_KEY, PRIVATE_VALUE);
  await request
    .post("/v2/site/setting/set")
    .set("Authorization", adminToken)
    .send({ key: "siteInfo", value: { name: "公开站点", description: "公开描述" } });
});

describe("GET /v2/site/setting/get 私有设置项保护", () => {
  it("未登录读取弹幕密钥设置应返回 404 且不包含密钥", async () => {
    const res = await request
      .get("/v2/site/setting/get")
      .query({ key: PRIVATE_KEY });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain(PRIVATE_VALUE.appSecret);
  });

  it("普通登录用户读取弹幕密钥设置应返回 404", async () => {
    const res = await request
      .get("/v2/site/setting/get")
      .query({ key: PRIVATE_KEY })
      .set("Authorization", plainToken);

    expect(res.status).toBe(404);
    expect(res.body.code).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain(PRIVATE_VALUE.appSecret);
  });

  it("公开设置项未登录仍可读取", async () => {
    const siteInfo = await request
      .get("/v2/site/setting/get")
      .query({ key: "siteInfo" });
    expect(siteInfo.status).toBe(200);
    expect(siteInfo.body.data).toEqual({
      name: "公开站点",
      description: "公开描述",
    });

    const siteName = await request
      .get("/v2/site/setting/get")
      .query({ key: "site_name" });
    expect(siteName.status).toBe(200);
    expect(siteName.body.data).toBe("LavaAnime Test");
  });
});

describe("GET /v2/admin/site-setting/get", () => {
  it("未登录应返回 403", async () => {
    const res = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: PRIVATE_KEY });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe(403);
  });

  it("普通登录用户应返回 403", async () => {
    const res = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: PRIVATE_KEY })
      .set("Authorization", plainToken);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe(403);
  });

  it("管理员应能读取含密钥的完整设置", async () => {
    const res = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: PRIVATE_KEY })
      .set("Authorization", adminToken);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(PRIVATE_VALUE);
  });

  it("管理员读取不存在的 key 应返回 404", async () => {
    const res = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: `missing_${TS}` })
      .set("Authorization", adminToken);

    expect(res.status).toBe(404);
  });
});
