import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import supertest from "supertest";
import type { Server } from "node:http";
import { and, eq, inArray } from "drizzle-orm";
import {
  DEFAULT_INVITE_POLICY,
  INVITE_DAY_MS,
  maskInviterName,
} from "@lavaanime/shared";
import type { UserInviteOverview } from "@lavaanime/shared";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { user as userTable } from "../../common/database/schema/user.js";
import cache from "../../common/cache.js";
import { setEmailVerified } from "../../services/v2/user/user.js";
import { insertTestUser } from "../helpers/user.js";
import { getFormattedPassword } from "../../services/v2/user/password.js";
import { updateUserPermission } from "../../services/v2/user/profile.js";
import {
  getInvitePolicy,
  invalidateInvitePolicyCache,
  updateInvitePolicy,
} from "../../services/v2/user/invite-policy.js";
import {
  resetInviteCreateRateLimit,
  resetInvitePreviewRateLimit,
} from "../../services/v2/user/invite-code.js";
import { getAdminStats } from "../../services/v2/admin/stats.js";

// 固定一个本地 127.0.0.1 的持久测试服务器，避免 supertest 每次请求重新 listen(0)
// 在 macOS 上偶发撞到系统其他本地端口（如 Tailscale 本地 API）。
let server: Server;
let request: ReturnType<typeof supertest>;
const TS = Date.now();
const PASSWORD = "InvitePass1";

let seq = 0;
function nextKey(prefix: string) {
  seq += 1;
  return `${prefix}_${TS}_${seq}`;
}

interface TestUser {
  id: number;
  email: string;
  name: string;
  password: string;
  token: string;
  inviteCodeUsed: string;
}

let admin: TestUser;
let maskInviter: TestUser;

async function insertRawCode(
  code: string,
  values: Partial<typeof inviteCode.$inferInsert> = {},
) {
  await db.insert(inviteCode).values({
    code,
    code_creator: 1,
    create_time: new Date(),
    expiration_time: null,
    ...values,
  });
}

async function registerWithCode(opts: {
  prefix: string;
  name?: string;
  email?: string;
  password?: string;
  code?: string;
}): Promise<TestUser> {
  const key = nextKey(opts.prefix);
  const email = opts.email ?? `${key}@t.com`;
  const name = opts.name ?? key;
  const password = opts.password ?? PASSWORD;
  const code = opts.code ?? `INVU_${key}`.toUpperCase().slice(0, 100);
  if (!opts.code) {
    await insertRawCode(code);
  }

  const reg = await request.post("/v2/user/register").send({
    email,
    password,
    name,
    inviteCode: code,
  });
  expect(reg.status).toBe(200);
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
    inviteCodeUsed: code,
  };
}

async function prepareUser(
  prefix: string,
  opts: {
    verified?: boolean;
    daysAgo?: number;
    name?: string;
    avatarUrl?: string;
  } = {},
): Promise<TestUser> {
  const created = await registerWithCode({ prefix, name: opts.name });
  if (opts.verified ?? true) {
    await setEmailVerified(created.id, true);
  }
  if (opts.daysAgo !== undefined) {
    await db
      .update(userTable)
      .set({ create_time: new Date(Date.now() - opts.daysAgo * INVITE_DAY_MS) })
      .where(eq(userTable.id, created.id));
    delete cache.user[created.id];
  }
  if (opts.avatarUrl) {
    await patchUserData(created.id, { avatar: { url: opts.avatarUrl } });
  }
  return created;
}

async function patchUserData(userID: number, patch: Record<string, unknown>) {
  const [row] = await db
    .select({ data: userTable.data })
    .from(userTable)
    .where(eq(userTable.id, userID));
  const existing =
    row?.data && typeof row.data === "string"
      ? (JSON.parse(row.data) as Record<string, unknown>)
      : {};
  await db
    .update(userTable)
    .set({ data: JSON.stringify({ ...existing, ...patch }) })
    .where(eq(userTable.id, userID));
  delete cache.user[userID];
}

async function resetPolicy() {
  invalidateInvitePolicyCache();
  await updateInvitePolicy({ ...DEFAULT_INVITE_POLICY });
  resetInvitePreviewRateLimit();
  resetInviteCreateRateLimit();
}

async function createCodeFor(token: string, body: Record<string, unknown> = {}) {
  return request
    .post("/v2/user/invite/new")
    .set("Authorization", token)
    .send(body);
}

async function getOverview(token: string): Promise<UserInviteOverview> {
  const res = await request
    .get("/v2/user/invite/get")
    .set("Authorization", token);
  expect(res.status).toBe(200);
  return res.body.data as UserInviteOverview;
}

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  request = supertest(server);
  admin = await prepareUser("inv_admin", { verified: true, daysAgo: 40 });
  await updateUserPermission(admin.id, { admin: true });

  maskInviter = await prepareUser("inv_mask", {
    verified: true,
    daysAgo: 40,
    // 首字“岩”+ 尾字“a”，确保打码结果始终为 岩***a，同时每次运行名称唯一
    name: `岩浆块${TS}a`,
    avatarUrl: "https://example.com/mask-inviter.png",
  });
  await updateUserPermission(maskInviter.id, { invite: true, inviteQuota: 99 });
});

beforeEach(async () => {
  await resetPolicy();
});

afterAll(async () => {
  await resetPolicy();
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("GET /v2/user/invite/preview", () => {
  it("用户邀请码返回头像与打码名称", async () => {
    const created = await createCodeFor(maskInviter.token, { expireDays: 7 });
    expect(created.status).toBe(200);
    expect(created.body.data).toHaveLength(1);
    const code = created.body.data[0].code as string;
    expect(code).toMatch(/^[A-Z0-9]{12}$/);

    const preview = await request
      .get("/v2/user/invite/preview")
      .query({ code });
    expect(preview.status).toBe(200);
    expect(preview.body.data).toEqual({
      valid: true,
      source: "user",
      inviter: {
        avatarUrl: "https://example.com/mask-inviter.png",
        maskedName: "岩***a",
      },
    });
  });

  it("系统邀请码返回 source=admin 且无邀请人", async () => {
    const created = await createCodeFor(admin.token, { amount: 1 });
    expect(created.status).toBe(200);
    const code = created.body.data[0].code as string;

    const preview = await request
      .get("/v2/user/invite/preview")
      .query({ code });
    expect(preview.status).toBe(200);
    expect(preview.body.data).toEqual({
      valid: true,
      source: "admin",
      inviter: null,
    });
  });

  it("已使用邀请码返回 valid=false 且不泄露邀请人信息", async () => {
    const created = await createCodeFor(maskInviter.token, { expireDays: 7 });
    const code = created.body.data[0].code as string;
    await registerWithCode({ prefix: "previewused", code });

    const preview = await request
      .get("/v2/user/invite/preview")
      .query({ code });
    expect(preview.status).toBe(200);
    expect(preview.body.data).toEqual({ valid: false });
    const serialized = JSON.stringify(preview.body.data);
    expect(serialized).not.toContain("岩");
    expect(serialized).not.toContain("mask-inviter");
    expect(serialized).not.toContain("inviter");
  });

  it("已过期 / 已撤销 / 不存在的邀请码统一返回 valid=false", async () => {
    const expiredCode = `PRE_EXP_${TS}`;
    await insertRawCode(expiredCode, {
      code_creator: maskInviter.id,
      source: "user",
      expiration_time: new Date(Date.now() - 10_000),
    });
    const expired = await request
      .get("/v2/user/invite/preview")
      .query({ code: expiredCode });
    expect(expired.status).toBe(200);
    expect(expired.body.data).toEqual({ valid: false });

    const created = await createCodeFor(maskInviter.token, { expireDays: 7 });
    const revokedCode = created.body.data[0].code as string;
    const revokeRes = await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", maskInviter.token)
      .send({ code: revokedCode });
    expect(revokeRes.status).toBe(200);
    const revoked = await request
      .get("/v2/user/invite/preview")
      .query({ code: revokedCode });
    expect(revoked.body.data).toEqual({ valid: false });

    const missing = await request
      .get("/v2/user/invite/preview")
      .query({ code: `NO_SUCH_CODE_${TS}` });
    expect(missing.status).toBe(200);
    expect(missing.body.data).toEqual({ valid: false });
  });

  it("缺少 code 返回 400；每 IP 每分钟超过 30 次返回 429", async () => {
    const missingParam = await request.get("/v2/user/invite/preview");
    expect(missingParam.status).toBe(400);

    const code = `RL_${TS}`;
    const ip = "10.88.88.88";
    for (let i = 0; i < 30; i += 1) {
      const res = await request
        .get("/v2/user/invite/preview")
        .set("X-Forwarded-For", ip)
        .query({ code });
      expect(res.status).toBe(200);
    }
    const blocked = await request
      .get("/v2/user/invite/preview")
      .set("X-Forwarded-For", ip)
      .query({ code });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe(429);
  });
});

describe("POST /v2/user/register 原子核销", () => {
  it("并发使用同一个邀请码只能成功一个，code_user 写入真实新用户 ID", async () => {
    const code = `CONC_${TS}_A`;
    await insertRawCode(code);
    const emailA = `conc_a_${TS}@t.com`;
    const nameA = `conc_a_${TS}`;
    const emailB = `conc_b_${TS}@t.com`;
    const nameB = `conc_b_${TS}`;

    const [resA, resB] = await Promise.all([
      request.post("/v2/user/register").send({
        email: emailA,
        password: PASSWORD,
        name: nameA,
        inviteCode: code,
      }),
      request.post("/v2/user/register").send({
        email: emailB,
        password: PASSWORD,
        name: nameB,
        inviteCode: code,
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);
    const failed = resA.status === 400 ? resA : resB;
    expect(failed.body.message).toContain("邀请码");

    const successEmail = resA.status === 200 ? emailA : emailB;
    const successName = resA.status === 200 ? nameA : nameB;
    const [newUserRow] = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.email, successEmail));
    expect(newUserRow?.id).toBeDefined();

    const [codeRow] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code));
    expect(codeRow.code_user).toBe(newUserRow.id);
    expect(codeRow.use_time).not.toBeNull();

    const createdUsers = await db
      .select({ email: userTable.email })
      .from(userTable)
      .where(inArray(userTable.email, [emailA, emailB]));
    expect(createdUsers).toHaveLength(1);
    // 成功用户可正常登录
    const login = await request
      .post("/v2/user/login")
      .send({ account: successName, password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it("邮箱重复导致建号失败时不消耗邀请码", async () => {
    const existing = await registerWithCode({ prefix: "dupmail" });
    const code = `DUPMAIL_${TS}`;
    await insertRawCode(code);
    const newName = `dupmail_new_${TS}`;

    const failed = await request.post("/v2/user/register").send({
      email: existing.email,
      password: PASSWORD,
      name: newName,
      inviteCode: code,
    });
    expect(failed.status).toBe(400);
    expect(failed.body.message).toContain("邮箱");

    const [stillUnused] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code));
    expect(stillUnused.code_user).toBeNull();
    expect(stillUnused.use_time).toBeNull();
    expect(stillUnused.revoked_at).toBeNull();

    const newEmail = `dupmail_ok_${TS}@t.com`;
    const ok = await request.post("/v2/user/register").send({
      email: newEmail,
      password: PASSWORD,
      name: newName,
      inviteCode: code,
    });
    expect(ok.status).toBe(200);
    const [created] = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.email, newEmail));
    const [used] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code));
    expect(used.code_user).toBe(created.id);
  });

  it("昵称重复建号失败后不吞码，随后仍可正常注册", async () => {
    const existing = await registerWithCode({ prefix: "dupname" });
    const code = `DUPNAME_${TS}`;
    await insertRawCode(code);
    const newEmail = `dupname_new_${TS}@t.com`;

    const failed = await request.post("/v2/user/register").send({
      email: newEmail,
      password: PASSWORD,
      name: existing.name,
      inviteCode: code,
    });
    expect(failed.status).toBe(400);
    expect(failed.body.message).toContain("昵称");

    const [stillUnused] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code));
    expect(stillUnused.code_user).toBeNull();

    const ok = await request.post("/v2/user/register").send({
      email: newEmail,
      password: PASSWORD,
      name: `dupname_ok_${TS}`,
      inviteCode: code,
    });
    expect(ok.status).toBe(200);
  });

  it("已撤销与已过期的邀请码注册返回 400", async () => {
    const revokedCode = `REG_REVOKED_${TS}`;
    await insertRawCode(revokedCode, {
      revoked_at: new Date(),
      revoked_by: 1,
    });
    const revokedRes = await request.post("/v2/user/register").send({
      email: `reg_revoked_${TS}@t.com`,
      password: PASSWORD,
      name: `reg_revoked_${TS}`,
      inviteCode: revokedCode,
    });
    expect(revokedRes.status).toBe(400);
    expect(revokedRes.body.message).toContain("邀请码");

    const expiredCode = `REG_EXPIRED_${TS}`;
    await insertRawCode(expiredCode, {
      expiration_time: new Date(Date.now() - 1000),
    });
    const expiredRes = await request.post("/v2/user/register").send({
      email: `reg_expired_${TS}@t.com`,
      password: PASSWORD,
      name: `reg_expired_${TS}`,
      inviteCode: expiredCode,
    });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.message).toContain("邀请码");

    const created = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(
        inArray(userTable.email, [
          `reg_revoked_${TS}@t.com`,
          `reg_expired_${TS}@t.com`,
        ]),
      );
    expect(created).toHaveLength(0);
  });
});

describe("POST /v2/user/invite/new 普通用户自助生成", () => {
  it("未验证邮箱与注册天数不足时拒绝", async () => {
    const unverified = await prepareUser("unverified", {
      verified: false,
      daysAgo: 40,
    });
    const resEmail = await createCodeFor(unverified.token, { expireDays: 7 });
    expect(resEmail.status).toBe(403);
    expect(resEmail.body.message).toContain("邮箱");

    const newUser = await prepareUser("newbie", { verified: true, daysAgo: 10 });
    const resDays = await createCodeFor(newUser.token, { expireDays: 7 });
    expect(resDays.status).toBe(403);
    expect(resDays.body.message).toContain("天");
  });

  it("满足条件后可生成默认 7 天一次性邀请码，月度额度用尽后拒绝", async () => {
    const eligible = await prepareUser("eligible", {
      verified: true,
      daysAgo: 40,
    });
    const first = await createCodeFor(eligible.token, {});
    expect(first.status).toBe(200);
    expect(first.body.data).toHaveLength(1);
    const code1 = first.body.data[0].code as string;
    const expiration1 = new Date(first.body.data[0].expirationTime).getTime();
    expect(Math.abs(expiration1 - (Date.now() + 7 * INVITE_DAY_MS))).toBeLessThan(
      10_000,
    );

    const [row1] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code1));
    expect(row1.source).toBe("user");
    expect(row1.code_creator).toBe(eligible.id);
    expect(row1.revoked_at).toBeNull();
    expect(row1.expiration_time).not.toBeNull();

    const second = await createCodeFor(eligible.token, { expireDays: 7 });
    expect(second.status).toBe(200);
    const third = await createCodeFor(eligible.token, { expireDays: 7 });
    expect(third.status).toBe(403);
    expect(third.body.message).toContain("额度");

    const overview = await getOverview(eligible.token);
    expect(overview.eligibility.quota.usedCount).toBe(2);
    expect(overview.eligibility.quota.remaining).toBe(0);
    expect(overview.codes).toHaveLength(2);
  });

  it("支持无期限邀请码，并受管理员 allowNeverExpire / maxExpireDays 限制", async () => {
    const neverUser = await prepareUser("never", {
      verified: true,
      daysAgo: 40,
    });
    const never = await createCodeFor(neverUser.token, { expireDays: null });
    expect(never.status).toBe(200);
    expect(never.body.data[0].expirationTime).toBeNull();
    const [neverRow] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, never.body.data[0].code));
    expect(neverRow.expiration_time).toBeNull();

    await updateInvitePolicy({
      allowNeverExpire: false,
      maxExpireDays: 30,
      defaultExpireDays: 7,
    });
    const limitedUser = await prepareUser("limited", {
      verified: true,
      daysAgo: 40,
    });
    const nullRes = await createCodeFor(limitedUser.token, {
      expireDays: null,
    });
    expect(nullRes.status).toBe(400);
    expect(nullRes.body.message).toContain("无期限");

    const overRes = await createCodeFor(limitedUser.token, { expireDays: 31 });
    expect(overRes.status).toBe(400);
    expect(overRes.body.message).toContain("30");

    const okRes = await createCodeFor(limitedUser.token, { expireDays: 30 });
    expect(okRes.status).toBe(200);
    const exp = new Date(okRes.body.data[0].expirationTime).getTime();
    expect(Math.abs(exp - (Date.now() + 30 * INVITE_DAY_MS))).toBeLessThan(
      10_000,
    );
  });

  it("总开关关闭后普通用户被拒绝，管理员后台批量签发不受影响且 amount 上限 100", async () => {
    await updateInvitePolicy({ enabled: false });
    const eligible = await prepareUser("disabled", {
      verified: true,
      daysAgo: 40,
    });
    const denied = await createCodeFor(eligible.token, { expireDays: 7 });
    expect(denied.status).toBe(403);
    expect(denied.body.message).toContain("关闭");

    const adminRes = await createCodeFor(admin.token, { amount: 2 });
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data).toHaveLength(2);
    const codes = adminRes.body.data.map((item: { code: string }) => item.code);
    const rows = await db
      .select()
      .from(inviteCode)
      .where(inArray(inviteCode.code, codes));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.source).toBe("admin");
      expect(row.code_creator).toBe(admin.id);
      expect(row.expiration_time).toBeNull();
    }

    const tooMany = await createCodeFor(admin.token, { amount: 101 });
    expect(tooMany.status).toBe(400);
    const zero = await createCodeFor(admin.token, { amount: 0 });
    expect(zero.status).toBe(400);

    const expAt = Date.now() + 3 * INVITE_DAY_MS;
    const timed = await createCodeFor(admin.token, {
      amount: 1,
      expirationTime: expAt,
    });
    expect(timed.status).toBe(200);
    const [timedRow] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, timed.body.data[0].code));
    expect(
      Math.abs((timedRow.expiration_time?.getTime() ?? 0) - expAt),
    ).toBeLessThan(1000);
  });

  it("白名单可豁免邮箱与注册天数限制，并可覆盖单人月度额度", async () => {
    const whitelisted = await prepareUser("whitelist", {
      verified: false,
      daysAgo: 2,
    });
    await updateUserPermission(whitelisted.id, { invite: true });
    const first = await createCodeFor(whitelisted.token, {});
    expect(first.status).toBe(200);

    const overview = await getOverview(whitelisted.token);
    expect(overview.eligibility.whitelisted).toBe(true);
    expect(overview.eligibility.email.exempt).toBe(true);
    expect(overview.eligibility.registerDays.exempt).toBe(true);
    expect(overview.eligibility.quota.overridden).toBe(false);

    const second = await createCodeFor(whitelisted.token, {});
    expect(second.status).toBe(200);
    const third = await createCodeFor(whitelisted.token, {});
    expect(third.status).toBe(403);

    await updateInvitePolicy({ monthlyQuota: 1 });
    const overrideUser = await prepareUser("override", {
      verified: false,
      daysAgo: 2,
    });
    await updateUserPermission(overrideUser.id, {
      invite: true,
      inviteQuota: 2,
    });
    expect((await createCodeFor(overrideUser.token, {})).status).toBe(200);
    expect((await createCodeFor(overrideUser.token, {})).status).toBe(200);
    expect((await createCodeFor(overrideUser.token, {})).status).toBe(403);

    const overrideOverview = await getOverview(overrideUser.token);
    expect(overrideOverview.eligibility.quota.overridden).toBe(true);
    expect(overrideOverview.eligibility.quota.effectiveQuota).toBe(2);

    await updateUserPermission(overrideUser.id, { inviteQuota: null });
    const fallbackOverview = await getOverview(overrideUser.token);
    expect(fallbackOverview.eligibility.quota.overridden).toBe(false);
    expect(fallbackOverview.eligibility.quota.effectiveQuota).toBe(1);
  });

  it("已使用与已撤销的码仍计入当月额度，跨月后重新计算", async () => {
    const owner = await prepareUser("monthcount", {
      verified: true,
      daysAgo: 40,
    });
    const first = await createCodeFor(owner.token, { expireDays: 7 });
    const second = await createCodeFor(owner.token, { expireDays: 7 });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const code1 = first.body.data[0].code as string;
    const code2 = second.body.data[0].code as string;

    const revokeRes = await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", owner.token)
      .send({ code: code2 });
    expect(revokeRes.status).toBe(200);
    await registerWithCode({ prefix: "monthinvitee", code: code1 });

    const blocked = await createCodeFor(owner.token, { expireDays: 7 });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toContain("额度");

    // 将两张码的创建时间挪到上个月，仍按北京时间自然月重新计算
    const lastMonth = new Date(Date.now() - 40 * INVITE_DAY_MS);
    await db
      .update(inviteCode)
      .set({ create_time: lastMonth })
      .where(inArray(inviteCode.code, [code1, code2]));

    const refreshed = await createCodeFor(owner.token, { expireDays: 7 });
    expect(refreshed.status).toBe(200);
    const overview = await getOverview(owner.token);
    expect(overview.eligibility.quota.usedCount).toBe(1);
    expect(overview.eligibility.quota.remaining).toBe(1);
  });

  it("并发生成不会超过月度额度", async () => {
    await updateInvitePolicy({ monthlyQuota: 1 });
    const owner = await prepareUser("quotaconc", {
      verified: true,
      daysAgo: 40,
    });
    const [resA, resB] = await Promise.all([
      createCodeFor(owner.token, { expireDays: 7 }),
      createCodeFor(owner.token, { expireDays: 7 }),
    ]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 403]);

    const rows = await db
      .select({ code: inviteCode.code })
      .from(inviteCode)
      .where(
        and(
          eq(inviteCode.code_creator, owner.id),
          eq(inviteCode.source, "user"),
        ),
      );
    expect(rows).toHaveLength(1);
  });

  it("普通用户不能传任意时间戳、批量数量或非法天数", async () => {
    const owner = await prepareUser("badpayload", {
      verified: true,
      daysAgo: 40,
    });
    const withTimestamp = await createCodeFor(owner.token, {
      expirationTime: Date.now() + INVITE_DAY_MS,
    });
    expect(withTimestamp.status).toBe(400);

    const withAmount = await createCodeFor(owner.token, { amount: 2 });
    expect(withAmount.status).toBe(400);

    const badDays = await createCodeFor(owner.token, { expireDays: 0 });
    expect(badDays.status).toBe(400);

    const rows = await db
      .select({ code: inviteCode.code })
      .from(inviteCode)
      .where(eq(inviteCode.code_creator, owner.id));
    expect(rows).toHaveLength(0);
  });

  it("单用户生成接口存在轻量频控", async () => {
    await updateInvitePolicy({ monthlyQuota: 99 });
    const owner = await prepareUser("createrl", {
      verified: true,
      daysAgo: 40,
    });
    for (let i = 0; i < 10; i += 1) {
      const res = await createCodeFor(owner.token, { expireDays: 7 });
      expect(res.status).toBe(200);
    }
    const blocked = await createCodeFor(owner.token, { expireDays: 7 });
    expect(blocked.status).toBe(429);
    expect(blocked.body.data?.retryAfter).toBeGreaterThanOrEqual(1);
  });
});

describe("POST /v2/user/invite/revoke", () => {
  it("仅能撤销自己创建的未使用码，不能撤销他人或已使用码", async () => {
    const owner = await prepareUser("revokeowner", {
      verified: true,
      daysAgo: 40,
    });
    const other = await prepareUser("revokeother", {
      verified: true,
      daysAgo: 40,
    });

    const created = await createCodeFor(owner.token, { expireDays: 7 });
    expect(created.status).toBe(200);
    const code = created.body.data[0].code as string;

    const otherTry = await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", other.token)
      .send({ code });
    expect(otherTry.status).toBe(400);
    const [untouched] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code));
    expect(untouched.revoked_at).toBeNull();

    const ownRevoke = await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", owner.token)
      .send({ code });
    expect(ownRevoke.status).toBe(200);
    const [revoked] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, code));
    expect(revoked.revoked_at).not.toBeNull();
    expect(revoked.revoked_by).toBe(owner.id);

    const secondRevoke = await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", owner.token)
      .send({ code });
    expect(secondRevoke.status).toBe(400);

    const usedReg = await request.post("/v2/user/register").send({
      email: `revoked_reg_${TS}@t.com`,
      password: PASSWORD,
      name: `revoked_reg_${TS}`,
      inviteCode: code,
    });
    expect(usedReg.status).toBe(400);

    // 生成第二个码并使用，再尝试撤销应失败
    const second = await createCodeFor(owner.token, { expireDays: 7 });
    expect(second.status).toBe(200);
    const usedCode = second.body.data[0].code as string;
    await registerWithCode({ prefix: "revokeused", code: usedCode });
    const revokeUsed = await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", owner.token)
      .send({ code: usedCode });
    expect(revokeUsed.status).toBe(400);
    const [usedRow] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, usedCode));
    expect(usedRow.revoked_at).toBeNull();
    expect(usedRow.code_user).not.toBeNull();
  });
});

describe("双向邀请信息展示", () => {
  it("被邀请人看到打码邀请人，邀请人看到好友列表且不暴露邮箱", async () => {
    const created = await createCodeFor(maskInviter.token, { expireDays: 7 });
    const code = created.body.data[0].code as string;
    const invitee = await registerWithCode({ prefix: "invitee", code });

    const inviteeOverview = await getOverview(invitee.token);
    expect(inviteeOverview.invitedBy).not.toBeNull();
    expect(inviteeOverview.invitedBy?.source).toBe("user");
    expect(inviteeOverview.invitedBy?.inviter).toEqual({
      avatarUrl: "https://example.com/mask-inviter.png",
      maskedName: maskInviterName(maskInviter.name),
    });
    expect(inviteeOverview.invitedBy?.inviter?.maskedName).toBe("岩***a");
    expect(inviteeOverview.invitedBy?.joinedAt).toBeTruthy();
    expect(inviteeOverview.codes).toEqual([]);
    expect(inviteeOverview.invitedUsers).toEqual([]);

    const preview = await request
      .get("/v2/user/invite/preview")
      .query({ code });
    expect(preview.body.data.valid).toBe(false);

    const inviterOverview = await getOverview(maskInviter.token);
    const usedItem = inviterOverview.codes.find((item) => item.code === code);
    expect(usedItem).toBeDefined();
    expect(usedItem?.status).toBe("used");
    expect(usedItem?.usedBy).toEqual({ id: invitee.id, name: invitee.name });

    const friend = inviterOverview.invitedUsers.find(
      (item) => item.id === invitee.id,
    );
    expect(friend).toBeDefined();
    expect(friend?.name).toBe(invitee.name);
    expect(friend?.inviteCode).toBe(code);
    expect(friend?.source).toBe("user");
    expect(friend?.registerTime).toBeTruthy();
    expect(friend?.avatarUrl).toBeNull();

    const friendJson = JSON.stringify(inviterOverview.invitedUsers);
    expect(friendJson).not.toContain(invitee.email);
    expect(friendJson).not.toContain("@");
    const codesJson = JSON.stringify(inviterOverview.codes);
    expect(codesJson).not.toContain(invitee.email);
  });

  it("通过系统邀请码加入的用户看到系统邀请码来源", async () => {
    const created = await createCodeFor(admin.token, { amount: 1 });
    const code = created.body.data[0].code as string;
    const invitee = await registerWithCode({ prefix: "sysinvitee", code });

    const overview = await getOverview(invitee.token);
    expect(overview.invitedBy).not.toBeNull();
    expect(overview.invitedBy?.source).toBe("admin");
    expect(overview.invitedBy?.inviter).toBeNull();
    expect(overview.invitedBy?.joinedAt).toBeTruthy();

    const adminOverview = await getOverview(admin.token);
    const adminFriend = adminOverview.invitedUsers.find(
      (item) => item.id === invitee.id,
    );
    expect(adminFriend).toBeDefined();
    expect(adminFriend?.inviteCode).toBe(code);
    expect(adminFriend?.source).toBe("admin");
  });

  it("无邀请码记录的用户 invitedBy 为 null", async () => {
    const key = nextKey("direct");
    const email = `${key}@t.com`;
    await insertTestUser(email, getFormattedPassword(PASSWORD), key);
    const login = await request
      .post("/v2/user/login")
      .send({ account: key, password: PASSWORD });
    expect(login.status).toBe(200);
    const overview = await getOverview(login.body.data.token.value);
    expect(overview.invitedBy).toBeNull();
  });

  it("overview 返回完整条件状态，未达标用户可见原因", async () => {
    const fresh = await prepareUser("freshcond", {
      verified: false,
      daysAgo: 0,
    });
    const overview = await getOverview(fresh.token);
    expect(overview.policy).toEqual(DEFAULT_INVITE_POLICY);
    expect(overview.eligibility.canCreate).toBe(false);
    expect(overview.eligibility.email.satisfied).toBe(false);
    expect(overview.eligibility.registerDays.required).toBe(30);
    expect(overview.eligibility.registerDays.registeredDays).toBe(0);
    expect(overview.eligibility.registerDays.remainingDays).toBe(30);
    expect(overview.eligibility.quota.effectiveQuota).toBe(2);
    expect(overview.eligibility.quota.remaining).toBe(2);
    expect(overview.eligibility.blockedReason).toContain("邮箱");
  });
});

describe("管理员邀请规则配置、溯源列表与软撤销", () => {
  it("规则配置读写与权限校验", async () => {
    const plain = await prepareUser("ruleplain", {
      verified: true,
      daysAgo: 40,
    });
    const deniedGet = await request
      .get("/v2/admin/invite/settings")
      .set("Authorization", plain.token);
    expect(deniedGet.status).toBe(403);
    const deniedPost = await request
      .post("/v2/admin/invite/settings")
      .set("Authorization", plain.token)
      .send({ monthlyQuota: 5 });
    expect(deniedPost.status).toBe(403);

    const defaults = await request
      .get("/v2/admin/invite/settings")
      .set("Authorization", admin.token);
    expect(defaults.status).toBe(200);
    expect(defaults.body.data).toEqual(DEFAULT_INVITE_POLICY);

    const updated = await request
      .post("/v2/admin/invite/settings")
      .set("Authorization", admin.token)
      .send({
        enabled: true,
        requireVerifiedEmail: false,
        minRegisterDays: 12,
        monthlyQuota: 4,
        defaultExpireDays: 14,
        allowNeverExpire: false,
        maxExpireDays: 45,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      enabled: true,
      requireVerifiedEmail: false,
      minRegisterDays: 12,
      monthlyQuota: 4,
      defaultExpireDays: 14,
      allowNeverExpire: false,
      maxExpireDays: 45,
    });
    const persisted = await getInvitePolicy();
    expect(persisted.monthlyQuota).toBe(4);
    expect(persisted.maxExpireDays).toBe(45);

    const badQuota = await request
      .post("/v2/admin/invite/settings")
      .set("Authorization", admin.token)
      .send({ monthlyQuota: 100 });
    expect(badQuota.status).toBe(400);
    const badDays = await request
      .post("/v2/admin/invite/settings")
      .set("Authorization", admin.token)
      .send({ minRegisterDays: 3651 });
    expect(badDays.status).toBe(400);
  });

  it("列表返回来源、状态与创建者/使用者完整溯源并支持筛选搜索", async () => {
    const creator = await prepareUser("tracecreator", {
      verified: true,
      daysAgo: 40,
    });
    const first = await createCodeFor(creator.token, { expireDays: 7 });
    const second = await createCodeFor(creator.token, { expireDays: 7 });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const usedCode = first.body.data[0].code as string;
    const revokedCode = second.body.data[0].code as string;
    const invitee = await registerWithCode({ prefix: "tracefriend", code: usedCode });
    await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", creator.token)
      .send({ code: revokedCode });

    const expiredCode = `ADMIN_EXP_${TS}`;
    await insertRawCode(expiredCode, {
      code_creator: creator.id,
      source: "user",
      expiration_time: new Date(Date.now() - 5000),
    });
    const adminCodeRes = await createCodeFor(admin.token, { amount: 1 });
    const adminCode = adminCodeRes.body.data[0].code as string;

    const listRes = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ pageSize: 100 });
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.total).toBeGreaterThanOrEqual(4);
    const list = listRes.body.data.list as Array<Record<string, any>>;
    const usedItem = list.find((item) => item.code === usedCode);
    expect(usedItem).toBeDefined();
    expect(usedItem.source).toBe("user");
    expect(usedItem.status).toBe("used");
    expect(usedItem.creator).toEqual({
      id: creator.id,
      name: creator.name,
      email: creator.email,
    });
    expect(usedItem.usedBy).toEqual({
      id: invitee.id,
      name: invitee.name,
      email: invitee.email,
    });
    expect(usedItem.useTime).toBeTruthy();
    expect(usedItem.revokedAt).toBeNull();

    const revokedItem = list.find((item) => item.code === revokedCode);
    expect(revokedItem.status).toBe("revoked");
    expect(revokedItem.revokedAt).toBeTruthy();
    expect(revokedItem.revokedBy).toEqual({
      id: creator.id,
      name: creator.name,
      email: creator.email,
    });

    const expiredItem = list.find((item) => item.code === expiredCode);
    expect(expiredItem.status).toBe("expired");

    const adminItem = list.find((item) => item.code === adminCode);
    expect(adminItem.source).toBe("admin");
    expect(adminItem.status).toBe("valid");
    expect(adminItem.creator.id).toBe(admin.id);

    const filterStatus = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ status: "used", pageSize: 100 });
    const usedList = filterStatus.body.data.list as Array<Record<string, any>>;
    expect(usedList.length).toBeGreaterThanOrEqual(1);
    expect(usedList.every((item) => item.status === "used")).toBe(true);
    expect(usedList.some((item) => item.code === usedCode)).toBe(true);

    const filterSource = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ source: "user", pageSize: 100 });
    const sourceList = filterSource.body.data.list as Array<Record<string, any>>;
    expect(sourceList.length).toBeGreaterThanOrEqual(3);
    expect(sourceList.every((item) => item.source === "user")).toBe(true);

    const keywordByCode = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ keyword: usedCode, pageSize: 100 });
    expect(
      (keywordByCode.body.data.list as Array<{ code: string }>).some(
        (item) => item.code === usedCode,
      ),
    ).toBe(true);

    const keywordByUser = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ keyword: invitee.name, pageSize: 100 });
    const byUserList = keywordByUser.body.data.list as Array<Record<string, any>>;
    expect(byUserList.some((item) => item.code === usedCode)).toBe(true);

    const paged = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ page: 1, pageSize: 1 });
    expect(paged.body.data.list).toHaveLength(1);
    expect(paged.body.data.total).toBeGreaterThanOrEqual(4);
  });

  it("管理员批量软撤销只撤销未使用码，并更新统计与有效码列表", async () => {
    const target = await prepareUser("revoketarget", {
      verified: true,
      daysAgo: 40,
    });
    const validRes = await createCodeFor(admin.token, { amount: 1 });
    const validCode = validRes.body.data[0].code as string;
    const usedRes = await createCodeFor(target.token, { expireDays: 7 });
    const usedCode = usedRes.body.data[0].code as string;
    await registerWithCode({ prefix: "revokebatch", code: usedCode });

    const alreadyRevoked = await createCodeFor(target.token, { expireDays: 7 });
    const alreadyRevokedCode = alreadyRevoked.body.data[0].code as string;
    await request
      .post("/v2/user/invite/revoke")
      .set("Authorization", target.token)
      .send({ code: alreadyRevokedCode });

    const statsBefore = await getAdminStats();
    const revokeRes = await request
      .post("/v2/admin/invite/revoke")
      .set("Authorization", admin.token)
      .send({
        codes: [validCode, usedCode, alreadyRevokedCode, `MISSING_${TS}`],
      });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data).toEqual({ revoked: 1, skipped: 3 });

    const [revokedRow] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, validCode));
    expect(revokedRow.revoked_at).not.toBeNull();
    expect(revokedRow.revoked_by).toBe(admin.id);
    const [usedRow] = await db
      .select()
      .from(inviteCode)
      .where(eq(inviteCode.code, usedCode));
    expect(usedRow.revoked_at).toBeNull();

    const statsAfter = await getAdminStats();
    expect(statsAfter.validInviteCodeCount).toBe(
      statsBefore.validInviteCodeCount - 1,
    );

    const validCodesRes = await request
      .get("/v2/admin/invite/all-valid-codes")
      .set("Authorization", admin.token);
    const validCodes = validCodesRes.body.data as Array<{ code: string }>;
    expect(validCodes.some((item) => item.code === validCode)).toBe(false);

    const preview = await request
      .get("/v2/user/invite/preview")
      .query({ code: validCode });
    expect(preview.body.data).toEqual({ valid: false });

    const revokedList = await request
      .get("/v2/admin/invite/list")
      .set("Authorization", admin.token)
      .query({ status: "revoked", keyword: validCode, pageSize: 100 });
    const items = revokedList.body.data.list as Array<Record<string, any>>;
    expect(items).toHaveLength(1);
    expect(items[0].revokedBy.id).toBe(admin.id);
  });

  it("权限接口合并更新不清空头像，Zod 显式校验并清理缓存", async () => {
    const target = await prepareUser("permmerge", {
      verified: true,
      daysAgo: 40,
      avatarUrl: "https://example.com/perm-avatar.png",
    });
    await patchUserData(target.id, { bio: "保留简介" });

    const notAdmin = await request
      .post("/v2/user/info/permission")
      .set("Authorization", target.token)
      .send({ userID: target.id, permission: { invite: true } });
    expect(notAdmin.status).toBe(403);

    cache.user[target.id] = { cached: true };
    const update = await request
      .post("/v2/user/info/permission")
      .set("Authorization", admin.token)
      .send({
        userID: target.id,
        permission: { admin: false, invite: true, inviteQuota: 4 },
      });
    expect(update.status).toBe(200);
    expect(cache.user[target.id]).toBeUndefined();

    const info = await request
      .get("/v2/user/info")
      .set("Authorization", target.token);
    expect(info.status).toBe(200);
    expect(info.body.data.data.avatar).toEqual({
      url: "https://example.com/perm-avatar.png",
    });
    expect(info.body.data.data.bio).toBe("保留简介");
    expect(info.body.data.data.permission).toMatchObject({
      admin: false,
      invite: true,
      inviteQuota: 4,
    });

    const invalid = await request
      .post("/v2/user/info/permission")
      .set("Authorization", admin.token)
      .send({
        userID: target.id,
        permission: { inviteQuota: 1000 },
      });
    expect(invalid.status).toBe(400);

    const clearQuota = await request
      .post("/v2/user/info/permission")
      .set("Authorization", admin.token)
      .send({
        userID: target.id,
        permission: { invite: true, inviteQuota: null },
      });
    expect(clearQuota.status).toBe(200);
    const infoAfter = await request
      .get("/v2/user/info")
      .set("Authorization", target.token);
    expect(infoAfter.body.data.data.avatar).toEqual({
      url: "https://example.com/perm-avatar.png",
    });
    expect(infoAfter.body.data.data.permission.inviteQuota).toBeUndefined();

    const overview = await getOverview(target.token);
    expect(overview.eligibility.quota.overridden).toBe(false);
    expect(overview.eligibility.quota.effectiveQuota).toBe(2);
  });
});
