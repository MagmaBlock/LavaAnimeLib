import type { User } from "../../../types/models.js";
import config from "../../../common/env.js";
import { log } from "../../../common/tools/logger.js";
import { maskEmail } from "../../../common/tools/mask.js";
import type { EmailCodePurpose } from "../../../common/tools/mail-purpose.js";

import {
  consumeEmailCode,
  deleteEmailCode,
  EMAIL_CODE_POLICY,
  EmailCodeRateLimitError,
  EmailCodeVerifyError,
  hasRecentChangeOldProof,
  issueEmailCode,
  isValidEmail,
  normalizeEmail,
} from "./email-code.js";
import {
  findUserByID,
  findUsersByEmail,
  setEmailVerified,
  updateUserEmail,
  UserConflictError,
} from "./user.js";
import { changeUserPassword } from "./profile.js";
import { getFormattedPassword, testPassword } from "./password.js";
import {
  createToken,
  removeAllTokens,
  removeOtherTokens,
  saveToken,
} from "./token.js";
import {
  getMailSettings,
  isMailConfigured,
} from "../system/mail-settings.js";
import {
  MailNotConfiguredError,
  sendMail,
} from "../system/mailer.js";
import {
  buildCodeMail,
  resolveSiteName,
} from "../system/mail-template.js";

/** 业务规则错误，控制器统一转 400。 */
export class EmailAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailAuthError";
  }
}

export interface TokenPayload {
  token: {
    value: string;
    expirationTime: Date;
  };
  user: Omit<User, "password">;
}

const VERIFY_FAILURE_WINDOW_MS = 10 * 60 * 1000;
const VERIFY_FAILURE_LIMIT = 20;

interface VerifyFailureEntry {
  count: number;
  firstAt: number;
}

/**
 * 进程内的 IP 失败计数：数据库里的 attempts 只能锁单张码，
 * 这里兜底「换邮箱/换码继续猜」的爆破。单进程部署足够，重启即清零。
 */
const verifyFailureStore: Record<string, VerifyFailureEntry> = {};

function assertVerifyNotLocked(ip?: string): void {
  if (!ip) return;
  const entry = verifyFailureStore[ip];
  if (!entry) return;
  if (Date.now() - entry.firstAt > VERIFY_FAILURE_WINDOW_MS) {
    delete verifyFailureStore[ip];
    return;
  }
  if (entry.count >= VERIFY_FAILURE_LIMIT) {
    throw new EmailCodeRateLimitError(600, "验证码错误次数过多，请稍后再试");
  }
}

function recordVerifyFailure(ip?: string): void {
  if (!ip) return;
  const entry = verifyFailureStore[ip];
  if (!entry || Date.now() - entry.firstAt > VERIFY_FAILURE_WINDOW_MS) {
    verifyFailureStore[ip] = { count: 1, firstAt: Date.now() };
    return;
  }
  entry.count += 1;
}

function clearVerifyFailures(ip?: string): void {
  if (ip) delete verifyFailureStore[ip];
}

async function consumeWithIpGuard(
  ip: string | undefined,
  input: Parameters<typeof consumeEmailCode>[0]
) {
  assertVerifyNotLocked(ip);
  try {
    const consumed = await consumeEmailCode(input);
    clearVerifyFailures(ip);
    return consumed;
  } catch (error) {
    if (error instanceof EmailCodeVerifyError) recordVerifyFailure(ip);
    throw error;
  }
}

export interface EmailCodeStep {
  step: "verify_old" | "verify_new";
  targetEmail: string;
  retryAfter: number;
}

async function ensureMailConfigured(): Promise<void> {
  const settings = await getMailSettings();
  if (!isMailConfigured(settings)) {
    throw new MailNotConfiguredError();
  }
}

async function issueLoginToken(userID: number): Promise<{
  value: string;
  expirationTime: Date;
}> {
  const value = createToken();
  const expirationTime = new Date(
    Date.now() + 1000 * 60 * 60 * 24 * config.security.tokenExpirationTime
  );
  await saveToken(value, userID, expirationTime);
  return { value, expirationTime };
}

function withoutPassword(user: User): Omit<User, "password"> {
  const { password: _password, ...safeUser } = user;
  return safeUser;
}

interface DeliverCodeInput {
  email: string;
  purpose: EmailCodePurpose;
  userId: number | null;
  targetEmail?: string | null;
  requestIp?: string;
  /** false 表示邮箱不存在或不允许发信：仍然落库计限额，但不真发 */
  send: boolean;
}

/**
 * 发码 + 发信的唯一入口。发信失败时回收刚落库的码，
 * 避免用户被自己的失败请求卡在 60 秒冷却里。
 */
async function deliverEmailCode(input: DeliverCodeInput): Promise<void> {
  const issued = await issueEmailCode(input);

  if (!input.send) return;

  try {
    const siteName = await resolveSiteName();
    const content = buildCodeMail({
      code: issued.code,
      purpose: input.purpose,
      siteName,
      ttlMinutes: EMAIL_CODE_POLICY.ttlMinutes,
    });
    await sendMail({ to: input.email, ...content });
    log.info(
      {
        email: maskEmail(input.email),
        purpose: input.purpose,
        ip: input.requestIp,
      },
      "验证码邮件已发送"
    );
  } catch (error) {
    await deleteEmailCode(issued.id).catch((cleanupError) =>
      log.error(cleanupError, "回收验证码失败")
    );
    throw error;
  }
}

/**
 * 公开的「发送验证码」入口。邮箱不存在也返回同样结果：
 * 仍然写一行验证码（不发送），让响应路径与限流行为保持一致，防止枚举。
 */
export async function sendPublicEmailCode(input: {
  email: string;
  purpose: "login" | "reset_password";
  requestIp?: string;
}): Promise<void> {
  await ensureMailConfigured();

  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) throw new EmailAuthError("邮箱格式不正确");

  const users = await findUsersByEmail(email);
  if (users.length > 1) {
    log.warn(
      { email: maskEmail(email), count: users.length },
      "检测到重复邮箱，验证码发信被跳过"
    );
  }

  const owner = users.length === 1 ? users[0] : null;
  await deliverEmailCode({
    email,
    purpose: input.purpose,
    userId: owner?.id ?? null,
    requestIp: input.requestIp,
    send: owner !== null,
  });
}

/** 邮箱验证码登录。 */
export async function loginWithEmailCode(input: {
  email: string;
  code: string;
  requestIp?: string;
}): Promise<TokenPayload> {
  await ensureMailConfigured();

  const email = normalizeEmail(input.email);
  const consumed = await consumeWithIpGuard(input.requestIp, {
    email,
    purpose: "login",
    code: input.code,
  });

  const users = await findUsersByEmail(email);
  if (users.length === 0) {
    throw new EmailAuthError("验证码无效或已过期");
  }
  if (users.length > 1) {
    log.warn(
      { email: maskEmail(email), count: users.length },
      "检测到重复邮箱，验证码登录被拒绝"
    );
    throw new EmailAuthError("该邮箱暂不支持验证码登录，请使用账号密码登录");
  }

  const found = users[0];
  if (consumed.userId !== null && consumed.userId !== found.id) {
    // 发码后邮箱被改绑，旧码不再对应当前账号
    throw new EmailAuthError("验证码无效或已过期");
  }

  const wasVerified = found.email_verified === 1;
  const token = await issueLoginToken(found.id);

  if (!wasVerified) {
    // 只有「原本未验证、本次顺带自动过验」才踢其他设备；
    // 已验证用户日常用邮箱码登录不踢设备，保证多端同时在线。
    await setEmailVerified(found.id, true);
    await removeOtherTokens(token.value, found.id);
  }

  const fresh = (await findUserByID(found.id)) || { ...found, email_verified: 1 };

  return { token, user: withoutPassword(fresh) };
}

/**
 * 重置密码：校验验证码 → 改密 → 标记邮箱已验证 → 踢掉所有旧设备
 * → 再签发一个新 token（自动登录）。返回结构与登录接口一致。
 */
export async function resetPasswordWithCode(input: {
  email: string;
  code: string;
  password: string;
  requestIp?: string;
}): Promise<TokenPayload> {
  await ensureMailConfigured();

  const email = normalizeEmail(input.email);
  const consumed = await consumeWithIpGuard(input.requestIp, {
    email,
    purpose: "reset_password",
    code: input.code,
  });

  const users = await findUsersByEmail(email);
  if (users.length !== 1) {
    if (users.length > 1) {
      log.warn(
        { email: maskEmail(email), count: users.length },
        "检测到重复邮箱，重置密码被拒绝"
      );
    }
    throw new EmailAuthError("验证码无效或已过期");
  }

  const found = users[0];
  if (consumed.userId !== null && consumed.userId !== found.id) {
    throw new EmailAuthError("验证码无效或已过期");
  }

  await changeUserPassword(found.id, getFormattedPassword(input.password));
  await setEmailVerified(found.id, true);
  await removeAllTokens(found.id);

  const token = await issueLoginToken(found.id);
  const fresh = (await findUserByID(found.id)) || { ...found, email_verified: 1 };

  log.info({ userID: found.id }, "密码已通过邮箱验证码重置，旧会话已全部失效");

  return { token, user: withoutPassword(fresh) };
}

/** 验证当前登录账号的邮箱。 */
export async function verifyCurrentEmail(input: {
  user: User;
  code: string;
}): Promise<Omit<User, "password">> {
  await ensureMailConfigured();

  if (input.user.email_verified === 1) {
    throw new EmailAuthError("邮箱已验证，无需重复验证");
  }

  await consumeEmailCode({
    email: input.user.email,
    purpose: "verify_email",
    code: input.code,
    expectedUserId: input.user.id,
  });

  await setEmailVerified(input.user.id, true);
  const fresh = await findUserByID(input.user.id);
  return withoutPassword(fresh || { ...input.user, email_verified: 1 });
}

/** 给当前邮箱发验证码（验证邮箱用）。 */
export async function sendVerifyEmailCode(input: {
  user: User;
  requestIp?: string;
}): Promise<void> {
  await ensureMailConfigured();

  if (input.user.email_verified === 1) {
    throw new EmailAuthError("邮箱已验证，无需重复验证");
  }

  await deliverEmailCode({
    email: input.user.email,
    purpose: "verify_email",
    userId: input.user.id,
    requestIp: input.requestIp,
    send: true,
  });
}

function assertTargetFormat(targetEmail: string): string {
  const target = normalizeEmail(targetEmail);
  if (!isValidEmail(target)) throw new EmailAuthError("新邮箱格式不正确");
  return target;
}

function assertTargetDiffers(targetEmail: string, currentEmail: string): void {
  if (targetEmail === normalizeEmail(currentEmail)) {
    throw new EmailAuthError("新邮箱不能与当前邮箱相同");
  }
}

/** 目标邮箱不能被其他账号占用；换绑最终写库前会再查一次防并发占坑。 */
async function assertTargetAvailable(
  targetEmail: string,
  currentUserId: number
): Promise<void> {
  const owners = await findUsersByEmail(targetEmail);
  if (owners.some((owner) => owner.id !== currentUserId)) {
    throw new EmailAuthError("该邮箱已被其他账号使用");
  }
}

function assertPassword(user: User, password: string | undefined): void {
  if (!password) throw new EmailAuthError("请输入当前登录密码");
  if (!testPassword(password, user.password)) {
    throw new EmailAuthError("密码错误");
  }
}

/**
 * 换绑邮箱第一步：
 * - 未验证邮箱 → 凭当前密码，直接给新邮箱发码；
 * - 已验证邮箱 → 先给旧邮箱发确认码。
 */
export async function requestEmailChange(input: {
  user: User;
  targetEmail: string;
  password?: string;
  requestIp?: string;
}): Promise<EmailCodeStep> {
  await ensureMailConfigured();

  const targetEmail = assertTargetFormat(input.targetEmail);
  assertTargetDiffers(targetEmail, input.user.email);
  await assertTargetAvailable(targetEmail, input.user.id);

  if (input.user.email_verified !== 1) {
    assertPassword(input.user, input.password);
    await deliverEmailCode({
      email: targetEmail,
      purpose: "change_email_new",
      userId: input.user.id,
      targetEmail,
      requestIp: input.requestIp,
      send: true,
    });
    return {
      step: "verify_new",
      targetEmail,
      retryAfter: EMAIL_CODE_POLICY.resendSeconds,
    };
  }

  await deliverEmailCode({
    email: input.user.email,
    purpose: "change_email_old",
    userId: input.user.id,
    targetEmail,
    requestIp: input.requestIp,
    send: true,
  });
  return {
    step: "verify_old",
    targetEmail,
    retryAfter: EMAIL_CODE_POLICY.resendSeconds,
  };
}

/** 已验证用户：消费旧邮箱验证码，然后给新邮箱发码。 */
export async function verifyOldEmailForChange(input: {
  user: User;
  targetEmail: string;
  code: string;
  requestIp?: string;
}): Promise<EmailCodeStep> {
  await ensureMailConfigured();

  if (input.user.email_verified !== 1) {
    throw new EmailAuthError("当前邮箱尚未验证，请直接使用密码换绑");
  }

  const targetEmail = assertTargetFormat(input.targetEmail);
  assertTargetDiffers(targetEmail, input.user.email);
  await assertTargetAvailable(targetEmail, input.user.id);

  const consumed = await consumeEmailCode({
    email: input.user.email,
    purpose: "change_email_old",
    code: input.code,
    expectedUserId: input.user.id,
  });
  if (consumed.targetEmail !== targetEmail) {
    // 旧邮箱确认与目标邮箱必须成对，防止拿 A 目标的确认码去换 B 邮箱
    throw new EmailAuthError("验证码与目标邮箱不匹配，请重新发起换绑");
  }

  await deliverEmailCode({
    email: targetEmail,
    purpose: "change_email_new",
    userId: input.user.id,
    targetEmail,
    requestIp: input.requestIp,
    send: true,
  });

  return {
    step: "verify_new",
    targetEmail,
    retryAfter: EMAIL_CODE_POLICY.resendSeconds,
  };
}

/**
 * 新邮箱验证码重发：
 * - 未验证邮箱：重新校验密码即可；
 * - 已验证邮箱：要求 15 分钟内存在同一目标邮箱的旧邮箱确认记录，
 *   避免登录态被拿去向任意邮箱灌码。
 */
export async function resendNewEmailCode(input: {
  user: User;
  targetEmail: string;
  password?: string;
  requestIp?: string;
}): Promise<EmailCodeStep> {
  await ensureMailConfigured();

  const targetEmail = assertTargetFormat(input.targetEmail);
  assertTargetDiffers(targetEmail, input.user.email);
  await assertTargetAvailable(targetEmail, input.user.id);

  if (input.user.email_verified !== 1) {
    assertPassword(input.user, input.password);
  } else if (!(await hasRecentChangeOldProof(input.user.id, targetEmail))) {
    throw new EmailAuthError("请先验证当前邮箱后再重发");
  }

  await deliverEmailCode({
    email: targetEmail,
    purpose: "change_email_new",
    userId: input.user.id,
    targetEmail,
    requestIp: input.requestIp,
    send: true,
  });

  return {
    step: "verify_new",
    targetEmail,
    retryAfter: EMAIL_CODE_POLICY.resendSeconds,
  };
}

/**
 * 换绑邮箱最后一步：消费新邮箱验证码 → 再查一次占用 → 写库并标记已验证。
 * 换绑不做踢设备（主人已拍板），其他设备继续使用当前 token。
 */
export async function confirmEmailChange(input: {
  user: User;
  targetEmail: string;
  code: string;
}): Promise<{ email: string; email_verified: 1 }> {
  await ensureMailConfigured();

  const targetEmail = assertTargetFormat(input.targetEmail);
  assertTargetDiffers(targetEmail, input.user.email);

  const consumed = await consumeEmailCode({
    email: targetEmail,
    purpose: "change_email_new",
    code: input.code,
    expectedUserId: input.user.id,
  });
  if (consumed.userId !== input.user.id) {
    throw new EmailAuthError("验证码不属于当前账号，请重新发起换绑");
  }
  if (consumed.targetEmail !== targetEmail) {
    throw new EmailAuthError("验证码与目标邮箱不匹配，请重新发起换绑");
  }

  // 消费验证码后、写库前再查一次，尽量缩小并发占坑窗口
  await assertTargetAvailable(targetEmail, input.user.id);

  try {
    await updateUserEmail(input.user.id, targetEmail);
  } catch (error) {
    // 并发换绑到同一目标邮箱时由数据库唯一约束兜底
    if (error instanceof UserConflictError && error.field === "email") {
      throw new EmailAuthError("该邮箱已被其他账号使用");
    }
    throw error;
  }
  await setEmailVerified(input.user.id, true);

  log.info(
    { userID: input.user.id, email: maskEmail(targetEmail) },
    "用户邮箱已换绑"
  );

  return { email: targetEmail, email_verified: 1 };
}

/** 公开的站点邮件能力状态，前端据此决定是否展示邮箱相关入口。 */
export async function getMailStatus(): Promise<{ enabled: boolean }> {
  const settings = await getMailSettings();
  return { enabled: isMailConfigured(settings) };
}
