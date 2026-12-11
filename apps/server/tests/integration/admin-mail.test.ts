import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import supertest from "supertest";

const { outbox } = vi.hoisted(() => ({
  outbox: [] as Array<{ to: string; subject: string; text: string; html: string }>,
}));

vi.mock("../../services/v2/system/mailer.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/v2/system/mailer.js")>();
  return {
    ...actual,
    sendMail: async (mail: (typeof outbox)[number]) => {
      outbox.push(mail);
    },
    sendMailWithSettings: async (
      mail: (typeof outbox)[number],
      settings: { host?: string; port?: number; fromAddress?: string }
    ) => {
      if (!settings.host || !settings.port || !settings.fromAddress) {
        throw new actual.MailNotConfiguredError(
          "请先填写 SMTP 主机、端口与发件人地址"
        );
      }
      outbox.push(mail);
    },
  };
});

import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { updateUserData } from "../../services/v2/user/profile.js";
import {
  invalidateMailSettingsCache,
  updateMailSettings,
} from "../../services/v2/system/mail-settings.js";

const request = supertest(app);
const TS = Date.now();

let adminToken: string;
let plainToken: string;
let adminEmail: string;

beforeAll(async () => {
  const plainCode = `MAIL_PLAIN_${TS}`;
  const adminCode = `MAIL_ADMIN_${TS}`;
  await db.insert(inviteCode).values([
    { code: plainCode, code_creator: 1, expiration_time: null },
    { code: adminCode, code_creator: 1, expiration_time: null },
  ]);

  plainToken = "";
  await request.post("/v2/user/register").send({
    email: `mail_plain_${TS}@t.com`,
    password: "MailPlain11",
    name: `mail_plain_${TS}`,
    inviteCode: plainCode,
  });
  const plainLogin = await request.post("/v2/user/login").send({
    account: `mail_plain_${TS}`,
    password: "MailPlain11",
  });
  plainToken = plainLogin.body.data.token.value;

  adminEmail = `mail_admin_${TS}@t.com`;
  await request.post("/v2/user/register").send({
    email: adminEmail,
    password: "MailAdmin11",
    name: `mail_admin_${TS}`,
    inviteCode: adminCode,
  });
  const adminLogin = await request.post("/v2/user/login").send({
    account: `mail_admin_${TS}`,
    password: "MailAdmin11",
  });
  adminToken = adminLogin.body.data.token.value;
  await updateUserData(
    { permission: { admin: true } },
    adminLogin.body.data.user.id
  );

  invalidateMailSettingsCache();
  await updateMailSettings({
    enabled: true,
    host: "smtp.example.com",
    port: 465,
    secure: true,
    requireTLS: false,
    user: "no-reply@example.com",
    password: "admin-secret",
    fromAddress: "no-reply@example.com",
    fromName: "LavaAnime Test",
    replyTo: "",
    clearPassword: true,
  });
  await updateMailSettings({ password: "admin-secret" });
});

beforeEach(() => {
  outbox.length = 0;
});

describe("SMTP 配置脱敏", () => {
  it("普通用户访问管理接口返回 403", async () => {
    for (const [method, path] of [
      ["get", "/v2/admin/mail/settings"],
      ["post", "/v2/admin/mail/settings"],
      ["post", "/v2/admin/mail/test"],
    ] as const) {
      const res = await request[method](path)
        .set("Authorization", plainToken)
        .send({});
      expect(res.status).toBe(403);
    }
  });

  it("管理员读取配置时不包含密码明文", async () => {
    const res = await request
      .get("/v2/admin/mail/settings")
      .set("Authorization", adminToken);

    expect(res.status).toBe(200);
    expect(res.body.data.password).toBeUndefined();
    expect(res.body.data.hasPassword).toBe(true);
    expect(res.body.data.configured).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain("admin-secret");
  });

  it("保存时留空密码不会覆盖已存密码", async () => {
    const res = await request
      .post("/v2/admin/mail/settings")
      .set("Authorization", adminToken)
      .send({ host: "smtp2.example.com", password: "" });

    expect(res.status).toBe(200);
    expect(res.body.data.hasPassword).toBe(true);

    const read = await request
      .get("/v2/admin/mail/settings")
      .set("Authorization", adminToken);
    expect(read.body.data.host).toBe("smtp2.example.com");
    expect(JSON.stringify(read.body)).not.toContain("admin-secret");
  });

  it("clearPassword 才会清空密码", async () => {
    const res = await request
      .post("/v2/admin/mail/settings")
      .set("Authorization", adminToken)
      .send({ clearPassword: true });

    expect(res.status).toBe(200);
    expect(res.body.data.hasPassword).toBe(false);

    await updateMailSettings({ password: "admin-secret" });
  });

  it("通用后台设置接口拒绝返回 mail_smtp", async () => {
    const adminRead = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: "mail_smtp" })
      .set("Authorization", adminToken);
    expect(adminRead.status).toBe(403);
    expect(JSON.stringify(adminRead.body)).not.toContain("admin-secret");

    const upperRead = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: "MAIL_SMTP" })
      .set("Authorization", adminToken);
    expect(upperRead.status).toBe(403);
    expect(JSON.stringify(upperRead.body)).not.toContain("admin-secret");

    const publicRead = await request
      .get("/v2/site/setting/get")
      .query({ key: "mail_smtp" });
    expect(publicRead.status).toBe(404);
    expect(JSON.stringify(publicRead.body)).not.toContain("admin-secret");
  });

  it("公开状态接口只暴露布尔值", async () => {
    const res = await request.get("/v2/site/mail/status");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ enabled: true });
  });
});

describe("POST /v2/admin/mail/test", () => {
  it("用当前表单值发送测试邮件，并记录最近测试结果", async () => {
    const res = await request
      .post("/v2/admin/mail/test")
      .set("Authorization", adminToken)
      .send({ to: `receiver_${TS}@t.com` });

    expect(res.status).toBe(200);
    expect(res.body.data.to).toBe(`receiver_${TS}@t.com`);
    expect(res.body.data.settings.lastTestOk).toBe(true);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].subject).toContain("邮件服务测试");

    const read = await request
      .get("/v2/admin/mail/settings")
      .set("Authorization", adminToken);
    expect(read.body.data.lastTestOk).toBe(true);
    expect(read.body.data.lastTestAt).toBeTruthy();
  });

  it("收件人留空时默认发给当前管理员邮箱", async () => {
    const res = await request
      .post("/v2/admin/mail/test")
      .set("Authorization", adminToken)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.data.to).toBe(adminEmail);
  });

  it("表单缺少主机时返回 400 并记录失败原因", async () => {
    const res = await request
      .post("/v2/admin/mail/test")
      .set("Authorization", adminToken)
      .send({ config: { host: "", port: 465, fromAddress: "" } });

    expect(res.status).toBe(400);

    const read = await request
      .get("/v2/admin/mail/settings")
      .set("Authorization", adminToken);
    expect(read.body.data.lastTestOk).toBe(false);
    expect(read.body.data.lastTestError).toBeTruthy();
  });
});
