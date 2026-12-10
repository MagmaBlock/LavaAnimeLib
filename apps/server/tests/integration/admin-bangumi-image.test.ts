import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { updateUserData } from "../../services/v2/user/profile.js";
import {
  getBangumiImageSettings,
  updateBangumiImageSettings,
} from "../../services/v2/bangumi/image-settings.js";

const request = supertest(app);
const TS = Date.now();

let token: string;
let plainToken: string;

beforeAll(async () => {
  const plainCode = `IMG_PLAIN_${TS}`;
  const adminCode = `IMG_ADMIN_${TS}`;
  await db.insert(inviteCode).values([
    { code: plainCode, code_creator: 1, expiration_time: null },
    { code: adminCode, code_creator: 1, expiration_time: null },
  ]);

  await request.post("/v2/user/register").send({
    email: `img_plain_${TS}@t.com`,
    password: "PlainTest11",
    name: `img_plain_${TS}`,
    inviteCode: plainCode,
  });
  const plainLogin = await request.post("/v2/user/login").send({
    account: `img_plain_${TS}`,
    password: "PlainTest11",
  });
  plainToken = plainLogin.body.data.token.value;

  await request.post("/v2/user/register").send({
    email: `img_admin_${TS}@t.com`,
    password: "ImgAdmin11",
    name: `img_admin_${TS}`,
    inviteCode: adminCode,
  });
  const adminLogin = await request.post("/v2/user/login").send({
    account: `img_admin_${TS}`,
    password: "ImgAdmin11",
  });
  token = adminLogin.body.data.token.value;
  await updateUserData({ permission: { admin: true } }, adminLogin.body.data.user.id);
});

afterAll(async () => {
  await updateBangumiImageSettings({
    enabled: false,
    baseUrl: "https://lain.bgm.tv",
    size: "large",
    suffix: "",
  });
});

describe("GET /v2/admin/bangumi-image/settings", () => {
  it("未登录应返回 403", async () => {
    const res = await request.get("/v2/admin/bangumi-image/settings");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(403);
  });

  it("普通用户应返回 403", async () => {
    const res = await request
      .get("/v2/admin/bangumi-image/settings")
      .set("Authorization", plainToken);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(403);
  });

  it("管理员可读取配置", async () => {
    const res = await request
      .get("/v2/admin/bangumi-image/settings")
      .set("Authorization", token);
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    expect(res.body.data).toHaveProperty("enabled");
    expect(res.body.data).toHaveProperty("size");
    expect(res.body.data).toHaveProperty("baseUrl");
    expect(res.body.data).toHaveProperty("suffix");
  });
});

describe("POST /v2/admin/bangumi-image/settings", () => {
  it("普通用户不能修改", async () => {
    const res = await request
      .post("/v2/admin/bangumi-image/settings")
      .set("Authorization", plainToken)
      .send({ enabled: true, baseUrl: "https://images.example.com/bgm/" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(403);
  });

  it("不合法的镜像地址应返回 400", async () => {
    const res = await request
      .post("/v2/admin/bangumi-image/settings")
      .set("Authorization", token)
      .send({ enabled: true, baseUrl: "not-a-url" });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("http");
  });

  it("开启镜像并保存后应回显，关闭后立即恢复", async () => {
    const saved = await request
      .post("/v2/admin/bangumi-image/settings")
      .set("Authorization", token)
      .send({
        enabled: true,
        baseUrl: "https://images.example.com/bgm/",
        size: "common",
        suffix: "/poster",
      });
    expect(saved.status).toBe(200);
    expect(saved.body.data).toEqual({
      enabled: true,
      baseUrl: "https://images.example.com/bgm",
      size: "common",
      suffix: "/poster",
    });

    expect(await getBangumiImageSettings()).toEqual(saved.body.data);

    const closed = await request
      .post("/v2/admin/bangumi-image/settings")
      .set("Authorization", token)
      .send({ enabled: false });
    expect(closed.status).toBe(200);
    expect(closed.body.data.enabled).toBe(false);
    expect(await getBangumiImageSettings()).toEqual(closed.body.data);
  });
});
