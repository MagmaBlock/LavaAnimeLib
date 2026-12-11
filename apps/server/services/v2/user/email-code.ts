import { createHash, randomBytes, randomInt } from "node:crypto";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  isNull,
  lt,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { emailVerificationCode } from "../../../common/database/schema/email-verification-code.js";
import { log } from "../../../common/tools/logger.js";
import type { EmailCodePurpose } from "../../../common/tools/mail-purpose.js";

/** 验证码策略集中在这里，测试直接引用，避免魔法数字漂移。 */
export const EMAIL_CODE_POLICY = {
  /** 有效期（分钟） */
  ttlMinutes: 10,
  /** 单条验证码最大尝试次数，超过即作废，必须重新获取 */
  maxAttempts: 5,
  /** 同一邮箱 + 同一用途的重发冷却（秒） */
  resendSeconds: 60,
  /** 同一邮箱 + 同一用途每小时上限 */
  perEmailHourly: 5,
  /** 同一邮箱 + 同一用途每天上限 */
  perEmailDaily: 10,
  /** 同一 IP 每小时上限（所有用途合计） */
  perIpHourly: 20,
  /** 过期行保留天数，供审计与限流计数 */
  retentionDays: 7,
} as const;

export class EmailCodeRateLimitError extends Error {
  /** 建议前端倒计时秒数 */
  readonly retryAfter: number;

  constructor(retryAfter: number, message = "请求过于频繁，请稍后再试") {
    super(message);
    this.name = "EmailCodeRateLimitError";
    this.retryAfter = Math.max(1, Math.ceil(retryAfter));
  }
}

export type EmailCodeVerifyFailReason =
  | "expired"
  | "invalid"
  | "too_many_attempts";

export class EmailCodeVerifyError extends Error {
  readonly reason: EmailCodeVerifyFailReason;

  constructor(reason: EmailCodeVerifyFailReason) {
    super(
      reason === "expired"
        ? "验证码已过期，请重新获取"
        : reason === "too_many_attempts"
          ? "验证码错误次数过多，请重新获取"
          : "验证码错误"
    );
    this.name = "EmailCodeVerifyError";
    this.reason = reason;
  }
}

export function normalizeEmail(email: string): string {
  return (email ?? "").trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 100) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hashCode(code: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

async function countInWindow(
  filters: SQL[],
  windowMs: number
): Promise<number> {
  const since = new Date(Date.now() - windowMs);
  const [row] = await db
    .select({ total: count() })
    .from(emailVerificationCode)
    .where(and(...filters, gt(emailVerificationCode.created_at, since)));
  return Number(row?.total ?? 0);
}

/**
 * 命中窗口上限时，返回"最早那条记录滑出窗口还要多少秒"，让前端倒计时是准的。
 */
async function windowRetryAfter(
  filters: SQL[],
  limit: number,
  windowMs: number
): Promise<number | null> {
  const since = new Date(Date.now() - windowMs);
  const [row] = await db
    .select({ total: count() })
    .from(emailVerificationCode)
    .where(and(...filters, gt(emailVerificationCode.created_at, since)));
  if (Number(row?.total ?? 0) < limit) return null;

  const [oldest] = await db
    .select({ created_at: emailVerificationCode.created_at })
    .from(emailVerificationCode)
    .where(and(...filters, gt(emailVerificationCode.created_at, since)))
    .orderBy(asc(emailVerificationCode.created_at))
    .limit(1);

  const elapsed = oldest?.created_at
    ? (Date.now() - new Date(oldest.created_at).getTime()) / 1000
    : windowMs / 1000;
  return Math.max(1, Math.ceil(windowMs / 1000 - elapsed));
}

/**
 * 发码前风控：冷却 → 邮箱小时/日限额 → IP 小时限额。
 * 任何一项超限都抛 EmailCodeRateLimitError，controller 统一转 429。
 */
export async function enforceSendLimits(
  email: string,
  purpose: EmailCodePurpose,
  requestIp?: string
): Promise<void> {
  const emailFilters = [
    eq(emailVerificationCode.email, email),
    eq(emailVerificationCode.purpose, purpose),
  ];

  const [last] = await db
    .select({ created_at: emailVerificationCode.created_at })
    .from(emailVerificationCode)
    .where(and(...emailFilters))
    .orderBy(desc(emailVerificationCode.id))
    .limit(1);

  if (last?.created_at) {
    const elapsed = (Date.now() - new Date(last.created_at).getTime()) / 1000;
    if (elapsed < EMAIL_CODE_POLICY.resendSeconds) {
      throw new EmailCodeRateLimitError(
        EMAIL_CODE_POLICY.resendSeconds - elapsed,
        `发送太频繁，请 ${Math.max(1, Math.ceil(EMAIL_CODE_POLICY.resendSeconds - elapsed))} 秒后再试`
      );
    }
  }

  const hourly = await windowRetryAfter(
    emailFilters,
    EMAIL_CODE_POLICY.perEmailHourly,
    HOUR_MS
  );
  if (hourly !== null) {
    throw new EmailCodeRateLimitError(hourly, "该邮箱验证码请求过于频繁，请稍后再试");
  }

  const daily = await windowRetryAfter(
    emailFilters,
    EMAIL_CODE_POLICY.perEmailDaily,
    DAY_MS
  );
  if (daily !== null) {
    throw new EmailCodeRateLimitError(daily, "该邮箱今日验证码次数已达上限，请明天再试");
  }

  if (requestIp) {
    const ipFilters = [eq(emailVerificationCode.request_ip, requestIp)];
    const ipHourlyCount = await countInWindow(ipFilters, HOUR_MS);
    if (ipHourlyCount >= EMAIL_CODE_POLICY.perIpHourly) {
      throw new EmailCodeRateLimitError(3600, "当前网络请求过于频繁，请稍后再试");
    }
  }
}

export interface IssueEmailCodeInput {
  email: string;
  purpose: EmailCodePurpose;
  userId?: number | null;
  /** 换绑流程：本次验证最终要换到的目标邮箱 */
  targetEmail?: string | null;
  requestIp?: string;
}

export interface IssuedEmailCode {
  id: number;
  code: string;
  expiresAt: Date;
}

/**
 * 生成并落库一条验证码。返回明文 code 只用于立刻发信，绝不写日志。
 * 调用方负责：先判断 SMTP 是否可用（不可用直接 503，不消耗额度）。
 */
export async function issueEmailCode(
  input: IssueEmailCodeInput
): Promise<IssuedEmailCode> {
  const email = normalizeEmail(input.email);
  await enforceSendLimits(email, input.purpose, input.requestIp);

  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const salt = randomBytes(8).toString("hex");
  const expiresAt = new Date(
    Date.now() + EMAIL_CODE_POLICY.ttlMinutes * 60 * 1000
  );

  const [result] = await db.insert(emailVerificationCode).values({
    email,
    purpose: input.purpose,
    user_id: input.userId ?? null,
    target_email: input.targetEmail ? normalizeEmail(input.targetEmail) : null,
    code_hash: hashCode(code, salt),
    salt,
    attempts: 0,
    expires_at: expiresAt,
    request_ip: input.requestIp ?? null,
  });

  return { id: Number(result.insertId), code, expiresAt };
}

/** 发信失败时回收占用的额度，避免用户被自己的失败请求卡 60 秒。 */
export async function deleteEmailCode(id: number): Promise<void> {
  await db.delete(emailVerificationCode).where(eq(emailVerificationCode.id, id));
}

export interface ConsumeEmailCodeInput {
  email: string;
  purpose: EmailCodePurpose;
  code: string;
  /** 需要绑定账号的用途传入当前登录用户，用于拒绝跨账号使用 */
  expectedUserId?: number;
}

export interface ConsumedEmailCode {
  id: number;
  email: string;
  purpose: EmailCodePurpose;
  userId: number | null;
  /** 换绑流程里这张码对应的目标邮箱 */
  targetEmail: string | null;
}

/**
 * 校验并消费验证码。同一个 (email, purpose) 只认最新一条未消费记录；
 * 并发下用 consumed_at + attempts 做 CAS，避免一个码被用两次。
 */
export async function consumeEmailCode(
  input: ConsumeEmailCodeInput
): Promise<ConsumedEmailCode> {
  const email = normalizeEmail(input.email);
  const [row] = await db
    .select()
    .from(emailVerificationCode)
    .where(
      and(
        eq(emailVerificationCode.email, email),
        eq(emailVerificationCode.purpose, input.purpose),
        isNull(emailVerificationCode.consumed_at)
      )
    )
    .orderBy(desc(emailVerificationCode.id))
    .limit(1);

  if (!row) throw new EmailCodeVerifyError("invalid");

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    throw new EmailCodeVerifyError("expired");
  }

  if (row.attempts >= EMAIL_CODE_POLICY.maxAttempts) {
    throw new EmailCodeVerifyError("too_many_attempts");
  }

  if (
    input.expectedUserId !== undefined &&
    row.user_id !== null &&
    row.user_id !== input.expectedUserId
  ) {
    // 别人账号的码，不计入 attempts，直接当作无效，防止探测
    throw new EmailCodeVerifyError("invalid");
  }

  if (hashCode(input.code, row.salt) !== row.code_hash) {
    await db
      .update(emailVerificationCode)
      .set({ attempts: sql`${emailVerificationCode.attempts} + 1` })
      .where(eq(emailVerificationCode.id, row.id));
    const remaining = EMAIL_CODE_POLICY.maxAttempts - row.attempts - 1;
    throw new EmailCodeVerifyError(remaining > 0 ? "invalid" : "too_many_attempts");
  }

  const [updated] = await db
    .update(emailVerificationCode)
    .set({ consumed_at: new Date() })
    .where(
      and(
        eq(emailVerificationCode.id, row.id),
        isNull(emailVerificationCode.consumed_at),
        eq(emailVerificationCode.attempts, row.attempts)
      )
    );

  if (Number(updated.affectedRows) === 0) {
    // 并发下被另一个请求抢先消费
    throw new EmailCodeVerifyError("invalid");
  }

  return {
    id: row.id,
    email: row.email,
    purpose: row.purpose as EmailCodePurpose,
    userId: row.user_id ?? null,
    targetEmail: row.target_email ?? null,
  };
}

/**
 * 换绑流程里判断"刚才是否已经通过旧邮箱验证"：
 * 最近 withinMinutes 内存在一条已消费的 change_email_old，且属于同一账号与同一目标邮箱。
 */
export async function hasRecentChangeOldProof(
  userId: number,
  targetEmail: string,
  withinMinutes = 15
): Promise<boolean> {
  const since = new Date(Date.now() - withinMinutes * 60 * 1000);
  const [row] = await db
    .select({ id: emailVerificationCode.id })
    .from(emailVerificationCode)
    .where(
      and(
        eq(emailVerificationCode.user_id, userId),
        eq(emailVerificationCode.purpose, "change_email_old"),
        eq(emailVerificationCode.target_email, normalizeEmail(targetEmail)),
        gt(emailVerificationCode.consumed_at, since)
      )
    )
    .limit(1);
  return Boolean(row);
}

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * 启动时执行一次，之后每小时清理。定时器 unref，不阻止进程退出。
 * 只挂在 main.ts 上；测试导入 app 不会启动它。
 */
export function startEmailCodeCleanupScheduler(): NodeJS.Timeout {
  const run = () => {
    void cleanupExpiredEmailCodes()
      .then((deleted) => {
        if (deleted > 0) log.info({ deleted }, "已清理过期邮箱验证码");
      })
      .catch((error) => log.error(error, "清理邮箱验证码失败"));
  };

  run();
  const timer = setInterval(run, CLEANUP_INTERVAL_MS);
  timer.unref();
  return timer;
}

/** 启动时与每小时执行：清理过期超过 retentionDays 的行。 */
export async function cleanupExpiredEmailCodes(): Promise<number> {
  const before = new Date(
    Date.now() - EMAIL_CODE_POLICY.retentionDays * 24 * 60 * 60 * 1000
  );
  const [result] = await db
    .delete(emailVerificationCode)
    .where(lt(emailVerificationCode.expires_at, before));
  return Number(result.affectedRows ?? 0);
}
