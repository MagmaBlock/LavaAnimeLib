import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import supertest from "supertest";
import { eq } from "drizzle-orm";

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
    sendMailWithSettings: async (mail: (typeof outbox)[number]) => {
      outbox.push(mail);
    },
  };
});

import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { emailVerificationCode } from "../../common/database/schema/email-verification-code.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import {
  invalidateMailSettingsCache,
  updateMailSettings,
} from "../../services/v2/system/mail-settings.js";
import { setEmailVerified } from "../../services/v2/user/user.js";

const request = supertest(app);
const TS = Date.now();
let seq = 0;

interface TestUser {
  id: number;
  email: string;
  name: string;
  password: string;
  token: string;
}

function nextId(): number {
  seq += 1;
  return seq;
}

async function createUser(prefix: string): Promise<TestUser> {
  const id = nextId();
  const invite = `${prefix}_${TS}_${id}`;
  const email = `${prefix}_${TS}_${id}@t.com`;
  const name = `${prefix}_${TS}_${id}`;
  const password = "Passw0rd";

  await db.insert(inviteCode).values({
    code: invite,
    code_creator: 1,
    expiration_time: null,
  });

  const register = await request.post("/v2/user/register").send({
    email,
    password,
    name,
    inviteCode: invite,
  });
  expect(register.status).toBe(200);

  const login = await request.post("/v2/user/login").send({
    account: name,
    password,
  });
  expect(login.status).toBe(200);

  return {
    id: login.body.data.user.id,
    email,
    name,
    password,
    token: login.body.data.token.value,
  };
}

function lastSentCode(): string {
  const text = outbox[outbox.length - 1]?.text ?? "";
  const match = text.match(/\d{6}/);
  if (!match) throw new Error("邮件里没有找到验证码");
  return match[0];
}

async function configureMail(enabled: boolean): Promise<void> {
  invalidateMailSettingsCache();
  await updateMailSettings({
    enabled,
    host: "127.0.0.1",
    port: 1025,
    secure: false,
    requireTLS: false,
    user: "",
    password: "",
    fromAddress: "no-reply@test.local",
    fromName: "LavaAnime Test",
    replyTo: "",
    clearPassword: true,
  });
}

beforeAll(async () => {
  await configureMail(true);
});

beforeEach(async () => {
  outbox.length = 0;
  await db.delete(emailVerificationCode);
});

describe("POST /v2/user/email-code/send 防账号枚举", () => {
  it("不存在的邮箱也返回同样的 200 文案，但不发信", async () => {
    const res = await request.post("/v2/user/email-code/send").send({
      email: `missing_${TS}_${nextId()}@t.com`,
      purpose: "login",
    });

    expect(res.status).toBe(200);
    expect(res.body.message).toContain("验证码已发送");
    expect(res.body.data.retryAfter).toBeGreaterThan(0);
    expect(outbox).toHaveLength(0);
  });

  it("存在的邮箱会收到验证码邮件", async () => {
    const user = await createUser("send");

    const res = await request.post("/v2/user/email-code/send").send({
      email: user.email,
      purpose: "login",
    });

    expect(res.status).toBe(200);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe(user.email);
    expect(outbox[0].subject).toContain("登录验证码");
    expect(lastSentCode()).toMatch(/^\d{6}$/);
  });

  it("purpose 白名单之外的用途被拒绝", async () => {
    const res = await request.post("/v2/user/email-code/send").send({
      email: `bad_purpose_${TS}@t.com`,
      purpose: "change_email_old",
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /v2/user/email-login", () => {
  it("原本未验证的账号：登录成功、自动过验并踢掉其他设备", async () => {
    const user = await createUser("firstver");
    const secondLogin = await request.post("/v2/user/login").send({
      account: user.name,
      password: user.password,
    });
    const otherToken = secondLogin.body.data.token.value;

    await request.post("/v2/user/email-code/send").send({
      email: user.email,
      purpose: "login",
    });
    const code = lastSentCode();

    const login = await request.post("/v2/user/email-login").send({
      email: user.email,
      code,
    });
    expect(login.status).toBe(200);
    expect(login.body.data.token.value).toBeTruthy();
    expect(login.body.data.user.email_verified).toBe(1);

    const newToken = login.body.data.token.value;
    const newSession = await request
      .get("/v2/user/info")
      .set("Authorization", newToken);
    expect(newSession.status).toBe(200);

    const oldSession = await request
      .get("/v2/user/info")
      .set("Authorization", user.token);
    expect(oldSession.status).toBe(401);

    const otherSession = await request
      .get("/v2/user/info")
      .set("Authorization", otherToken);
    expect(otherSession.status).toBe(401);
  });

  it("原本已验证的账号：日常验证码登录不踢其他设备", async () => {
    const user = await createUser("verified");
    await setEmailVerified(user.id, true);

    const secondLogin = await request.post("/v2/user/login").send({
      account: user.name,
      password: user.password,
    });
    const otherToken = secondLogin.body.data.token.value;

    await request.post("/v2/user/email-code/send").send({
      email: user.email,
      purpose: "login",
    });
    const login = await request.post("/v2/user/email-login").send({
      email: user.email,
      code: lastSentCode(),
    });

    expect(login.status).toBe(200);
    expect(login.body.data.user.email_verified).toBe(1);

    for (const token of [user.token, otherToken, login.body.data.token.value]) {
      const session = await request.get("/v2/user/info").set("Authorization", token);
      expect(session.status).toBe(200);
    }
  });

  it("验证码错误返回 400，跨用途不可用", async () => {
    const user = await createUser("cross");

    await request.post("/v2/user/email-code/send").send({
      email: user.email,
      purpose: "login",
    });
    const code = lastSentCode();

    const wrong = await request.post("/v2/user/email-login").send({
      email: user.email,
      code: code === "000000" ? "111111" : "000000",
    });
    expect(wrong.status).toBe(400);

    const crossPurpose = await request
      .post("/v2/user/password-reset/confirm")
      .send({ email: user.email, code, password: "NewPass123" });
    expect(crossPurpose.status).toBe(400);

    // 登录码没有被其它用途消耗，仍可正常登录
    const login = await request.post("/v2/user/email-login").send({
      email: user.email,
      code,
    });
    expect(login.status).toBe(200);
  });

  it("连续输错验证码会锁定当前验证码", async () => {
    const user = await createUser("brute");
    await request.post("/v2/user/email-code/send").send({
      email: user.email,
      purpose: "login",
    });
    const code = lastSentCode();
    const wrongCode = code === "000000" ? "111111" : "000000";

    let lastMessage = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await request.post("/v2/user/email-login").send({
        email: user.email,
        code: wrongCode,
      });
      expect(res.status).toBe(400);
      lastMessage = res.body.message;
    }
    expect(lastMessage).toContain("次数过多");

    const correct = await request.post("/v2/user/email-login").send({
      email: user.email,
      code,
    });
    expect(correct.status).toBe(400);
  });
});

describe("POST /v2/user/password-reset", () => {
  it("重置密码后踢掉全部旧设备，并直接签发新 token 自动登录", async () => {
    const user = await createUser("reset");
    const secondLogin = await request.post("/v2/user/login").send({
      account: user.name,
      password: user.password,
    });
    const otherToken = secondLogin.body.data.token.value;

    await request.post("/v2/user/password-reset/send").send({ email: user.email });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].subject).toContain("重置密码验证码");

    const confirm = await request
      .post("/v2/user/password-reset/confirm")
      .send({
        email: user.email,
        code: lastSentCode(),
        password: "BrandNew123",
      });

    expect(confirm.status).toBe(200);
    expect(confirm.body.data.token.value).toBeTruthy();
    expect(confirm.body.data.user.email_verified).toBe(1);

    const newToken = confirm.body.data.token.value;
    const newSession = await request
      .get("/v2/user/info")
      .set("Authorization", newToken);
    expect(newSession.status).toBe(200);
    expect(newSession.body.data.email_verified).toBe(1);

    for (const token of [user.token, otherToken]) {
      const oldSession = await request
        .get("/v2/user/info")
        .set("Authorization", token);
      expect(oldSession.status).toBe(401);
    }

    const oldPassword = await request.post("/v2/user/login").send({
      account: user.name,
      password: user.password,
    });
    expect(oldPassword.status).toBe(400);

    const newPassword = await request.post("/v2/user/login").send({
      account: user.name,
      password: "BrandNew123",
    });
    expect(newPassword.status).toBe(200);
  });

  it("邮箱不存在时同样返回 200 且不发信", async () => {
    const res = await request
      .post("/v2/user/password-reset/send")
      .send({ email: `nobody_${TS}@t.com` });
    expect(res.status).toBe(200);
    expect(outbox).toHaveLength(0);
  });
});

describe("邮箱验证与换绑", () => {
  it("验证当前邮箱后 email_verified 变为 1", async () => {
    const user = await createUser("verify");

    const send = await request
      .post("/v2/user/email/verify/send")
      .set("Authorization", user.token);
    expect(send.status).toBe(200);
    expect(outbox).toHaveLength(1);

    const wrong = await request
      .post("/v2/user/email/verify/confirm")
      .set("Authorization", user.token)
      .send({ code: lastSentCode() === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(400);

    const confirm = await request
      .post("/v2/user/email/verify/confirm")
      .set("Authorization", user.token)
      .send({ code: lastSentCode() });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.email_verified).toBe(1);

    const info = await request.get("/v2/user/info").set("Authorization", user.token);
    expect(info.body.data.email_verified).toBe(1);

    const again = await request
      .post("/v2/user/email/verify/send")
      .set("Authorization", user.token);
    expect(again.status).toBe(400);
  });

  it("未验证邮箱：凭密码换绑，成功后不踢当前设备", async () => {
    const user = await createUser("change_plain");
    const target = `change_plain_target_${TS}@t.com`;

    const noPassword = await request
      .post("/v2/user/email/change/request")
      .set("Authorization", user.token)
      .send({ targetEmail: target });
    expect(noPassword.status).toBe(400);
    expect(noPassword.body.message).toContain("密码");

    const wrongPassword = await request
      .post("/v2/user/email/change/request")
      .set("Authorization", user.token)
      .send({ targetEmail: target, password: "wrong-pass" });
    expect(wrongPassword.status).toBe(400);
    expect(wrongPassword.body.message).toContain("密码错误");

    const requestChange = await request
      .post("/v2/user/email/change/request")
      .set("Authorization", user.token)
      .send({ targetEmail: target, password: user.password });
    expect(requestChange.status).toBe(200);
    expect(requestChange.body.data.step).toBe("verify_new");
    expect(outbox[outbox.length - 1].to).toBe(target);

    const confirm = await request
      .post("/v2/user/email/change/confirm")
      .set("Authorization", user.token)
      .send({ targetEmail: target, code: lastSentCode() });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data).toEqual({ email: target, email_verified: 1 });

    const info = await request.get("/v2/user/info").set("Authorization", user.token);
    expect(info.status).toBe(200);
    expect(info.body.data.email).toBe(target);

    // 已经消费的码不能重复使用
    const replay = await request
      .post("/v2/user/email/change/confirm")
      .set("Authorization", user.token)
      .send({ targetEmail: target, code: lastSentCode() });
    expect(replay.status).toBe(400);
  });

  it("目标邮箱已被其他账号占用时拒绝换绑", async () => {
    const owner = await createUser("owner");
    const user = await createUser("occupied");

    const res = await request
      .post("/v2/user/email/change/request")
      .set("Authorization", user.token)
      .send({ targetEmail: owner.email, password: user.password });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("已被其他账号使用");
  });

  it("已验证邮箱：旧邮箱确认 → 新邮箱确认；重发在冷却后可用", async () => {
    const user = await createUser("chgver");
    await setEmailVerified(user.id, true);
    const target = `change_verified_target_${TS}@t.com`;

    const requestChange = await request
      .post("/v2/user/email/change/request")
      .set("Authorization", user.token)
      .send({ targetEmail: target });
    expect(requestChange.status).toBe(200);
    expect(requestChange.body.data.step).toBe("verify_old");
    expect(outbox[outbox.length - 1].to).toBe(user.email);

    // 还没验证旧邮箱，不允许直接给新邮箱灌码
    const earlyResend = await request
      .post("/v2/user/email/change/resend")
      .set("Authorization", user.token)
      .send({ targetEmail: target });
    expect(earlyResend.status).toBe(400);

    const verifyOld = await request
      .post("/v2/user/email/change/verify-old")
      .set("Authorization", user.token)
      .send({ targetEmail: target, code: lastSentCode() });
    expect(verifyOld.status).toBe(200);
    expect(verifyOld.body.data.step).toBe("verify_new");
    expect(outbox[outbox.length - 1].to).toBe(target);

    // 60 秒内重发被限流，并给出 retryAfter
    const limitedResend = await request
      .post("/v2/user/email/change/resend")
      .set("Authorization", user.token)
      .send({ targetEmail: target });
    expect(limitedResend.status).toBe(429);
    expect(limitedResend.body.data.retryAfter).toBeGreaterThan(0);

    // 模拟冷却时间已过
    await db
      .update(emailVerificationCode)
      .set({ created_at: new Date(Date.now() - 120_000) })
      .where(eq(emailVerificationCode.email, target));

    const resend = await request
      .post("/v2/user/email/change/resend")
      .set("Authorization", user.token)
      .send({ targetEmail: target });
    expect(resend.status).toBe(200);

    const confirm = await request
      .post("/v2/user/email/change/confirm")
      .set("Authorization", user.token)
      .send({ targetEmail: target, code: lastSentCode() });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.email).toBe(target);
  });

  it("别人的新邮箱验证码不能用于当前账号换绑", async () => {
    const userA = await createUser("cross_a");
    const userB = await createUser("cross_b");
    const target = `cross_target_${TS}@t.com`;

    await request
      .post("/v2/user/email/change/request")
      .set("Authorization", userA.token)
      .send({ targetEmail: target, password: userA.password });
    const code = lastSentCode();

    const stolen = await request
      .post("/v2/user/email/change/confirm")
      .set("Authorization", userB.token)
      .send({ targetEmail: target, code });
    expect(stolen.status).toBe(400);

    // 验证码仍然属于 A
    const legit = await request
      .post("/v2/user/email/change/confirm")
      .set("Authorization", userA.token)
      .send({ targetEmail: target, code });
    expect(legit.status).toBe(200);
  });
});

describe("SMTP 未配置时的降级", () => {
  it("发码接口统一返回 503", async () => {
    await configureMail(false);

    const send = await request.post("/v2/user/email-code/send").send({
      email: `degraded_${TS}@t.com`,
      purpose: "login",
    });
    expect(send.status).toBe(503);

    const reset = await request
      .post("/v2/user/password-reset/send")
      .send({ email: `degraded_${TS}@t.com` });
    expect(reset.status).toBe(503);

    const status = await request.get("/v2/site/mail/status");
    expect(status.status).toBe(200);
    expect(status.body.data.enabled).toBe(false);

    await configureMail(true);
  });
});
