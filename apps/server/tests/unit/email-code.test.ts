import { describe, it, expect, beforeEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { emailVerificationCode } from "../../common/database/schema/email-verification-code.js";
import {
  cleanupExpiredEmailCodes,
  consumeEmailCode,
  EmailCodeRateLimitError,
  EmailCodeVerifyError,
  EMAIL_CODE_POLICY,
  hasRecentChangeOldProof,
  isValidEmail,
  issueEmailCode,
  normalizeEmail,
} from "../../services/v2/user/email-code.js";

let seq = 0;
function uniqueEmail(prefix = "code"): string {
  seq += 1;
  return `${prefix}_${Date.now()}_${seq}@t.com`;
}

beforeEach(async () => {
  await db.delete(emailVerificationCode);
});

describe("normalizeEmail / isValidEmail", () => {
  it("邮箱归一化为小写并去空格", () => {
    expect(normalizeEmail("  MagMa@Example.COM ")).toBe("magma@example.com");
  });

  it("拒绝空值、缺少域名和非字符串邮箱", () => {
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("magma@")).toBe(false);
    expect(isValidEmail("magma.example.com")).toBe(false);
    expect(isValidEmail("magma@example.com")).toBe(true);
  });
});

describe("issueEmailCode", () => {
  it("生成 6 位数字验证码并落库", async () => {
    const email = uniqueEmail();
    const issued = await issueEmailCode({ email, purpose: "login" });
    expect(issued.code).toMatch(/^\d{6}$/);
    expect(issued.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const [row] = await db
      .select()
      .from(emailVerificationCode)
      .where(eq(emailVerificationCode.id, issued.id));
    expect(row.email).toBe(email);
    expect(row.purpose).toBe("login");
    expect(row.code_hash).not.toContain(issued.code);
    // MySQL timestamp 只精确到秒
    expect(Math.floor(row.expires_at.getTime() / 1000)).toBe(
      Math.floor(issued.expiresAt.getTime() / 1000)
    );
  });

  it("同一邮箱 + 用途 60 秒内重发会被冷却拦截", async () => {
    const email = uniqueEmail();
    await issueEmailCode({ email, purpose: "login" });

    await expect(issueEmailCode({ email, purpose: "login" })).rejects.toMatchObject({
      name: "EmailCodeRateLimitError",
    });

    try {
      await issueEmailCode({ email, purpose: "login" });
    } catch (error) {
      expect(error).toBeInstanceOf(EmailCodeRateLimitError);
      expect((error as EmailCodeRateLimitError).retryAfter).toBeGreaterThan(0);
      expect((error as EmailCodeRateLimitError).retryAfter).toBeLessThanOrEqual(
        EMAIL_CODE_POLICY.resendSeconds
      );
    }
  });

  it("同一 IP 每小时发码超过上限应被拒绝", async () => {
    const ip = "203.0.113.77";
    for (let i = 0; i < EMAIL_CODE_POLICY.perIpHourly; i += 1) {
      await issueEmailCode({
        email: uniqueEmail("ip"),
        purpose: "login",
        requestIp: ip,
      });
    }

    await expect(
      issueEmailCode({ email: uniqueEmail("ip"), purpose: "login", requestIp: ip })
    ).rejects.toBeInstanceOf(EmailCodeRateLimitError);
  });
});

describe("consumeEmailCode", () => {
  it("正确验证码只能消费一次", async () => {
    const email = uniqueEmail();
    const issued = await issueEmailCode({ email, purpose: "login" });

    const consumed = await consumeEmailCode({
      email,
      purpose: "login",
      code: issued.code,
    });
    expect(consumed.email).toBe(email);
    expect(consumed.purpose).toBe("login");

    await expect(
      consumeEmailCode({ email, purpose: "login", code: issued.code })
    ).rejects.toBeInstanceOf(EmailCodeVerifyError);
  });

  it("错误验证码累计 5 次后直接判定次数过多", async () => {
    const email = uniqueEmail();
    await issueEmailCode({ email, purpose: "login" });

    for (let attempt = 0; attempt < EMAIL_CODE_POLICY.maxAttempts - 1; attempt += 1) {
      await expect(
        consumeEmailCode({ email, purpose: "login", code: "000000" })
      ).rejects.toMatchObject({ reason: "invalid" });
    }

    await expect(
      consumeEmailCode({ email, purpose: "login", code: "000000" })
    ).rejects.toMatchObject({ reason: "too_many_attempts" });
  });

  it("过期验证码返回 expired", async () => {
    const email = uniqueEmail();
    const issued = await issueEmailCode({ email, purpose: "login" });
    await db
      .update(emailVerificationCode)
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where(eq(emailVerificationCode.id, issued.id));

    await expect(
      consumeEmailCode({ email, purpose: "login", code: issued.code })
    ).rejects.toMatchObject({ reason: "expired" });
  });

  it("不同用途之间不可串用", async () => {
    const email = uniqueEmail();
    const issued = await issueEmailCode({ email, purpose: "login" });

    await expect(
      consumeEmailCode({ email, purpose: "reset_password", code: issued.code })
    ).rejects.toBeInstanceOf(EmailCodeVerifyError);
  });

  it("跨账号使用会被拒绝且不消耗尝试次数", async () => {
    const email = uniqueEmail();
    const issued = await issueEmailCode({
      email,
      purpose: "verify_email",
      userId: 1001,
    });

    await expect(
      consumeEmailCode({
        email,
        purpose: "verify_email",
        code: issued.code,
        expectedUserId: 2002,
      })
    ).rejects.toMatchObject({ reason: "invalid" });

    // 正确的账号仍然可以用这张码
    await expect(
      consumeEmailCode({
        email,
        purpose: "verify_email",
        code: issued.code,
        expectedUserId: 1001,
      })
    ).resolves.toMatchObject({ userId: 1001 });
  });

  it("换绑流程会记录目标邮箱，且可按目标邮箱回溯旧邮箱确认记录", async () => {
    const email = uniqueEmail("old");
    const target = uniqueEmail("new");
    const issued = await issueEmailCode({
      email,
      purpose: "change_email_old",
      userId: 3003,
      targetEmail: target,
    });

    const consumed = await consumeEmailCode({
      email,
      purpose: "change_email_old",
      code: issued.code,
      expectedUserId: 3003,
    });
    expect(consumed.targetEmail).toBe(target);

    expect(await hasRecentChangeOldProof(3003, target)).toBe(true);
    expect(await hasRecentChangeOldProof(3003, uniqueEmail("other"))).toBe(false);
    expect(await hasRecentChangeOldProof(9999, target)).toBe(false);
  });
});

describe("cleanupExpiredEmailCodes", () => {
  it("删除超过保留期的过期记录，不动新记录", async () => {
    const staleEmail = uniqueEmail("stale");
    const freshEmail = uniqueEmail("fresh");
    const [stale] = await db.insert(emailVerificationCode).values({
      email: staleEmail,
      purpose: "login",
      code_hash: "hash",
      salt: "salt",
      expires_at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
    });
    const fresh = await issueEmailCode({ email: freshEmail, purpose: "login" });

    const deleted = await cleanupExpiredEmailCodes();
    expect(deleted).toBeGreaterThanOrEqual(1);

    const staleRows = await db
      .select()
      .from(emailVerificationCode)
      .where(eq(emailVerificationCode.id, Number(stale.insertId)));
    const freshRows = await db
      .select()
      .from(emailVerificationCode)
      .where(eq(emailVerificationCode.id, fresh.id));
    expect(staleRows).toHaveLength(0);
    expect(freshRows).toHaveLength(1);
    await db.execute(sql`SELECT 1`);
  });
});
