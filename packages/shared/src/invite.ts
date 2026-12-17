export type InviteCodeSource = "admin" | "user";

export type InviteCodeStatus = "valid" | "used" | "expired" | "revoked";

export interface InvitePolicySettings {
  /** 用户自助邀请功能总开关 */
  enabled: boolean;
  /** 要求已验证邮箱 */
  requireVerifiedEmail: boolean;
  /** 要求注册满 N 天（0 表示不限制） */
  minRegisterDays: number;
  /** 每自然月（北京时间）可创建邀请码数量 */
  monthlyQuota: number;
  /** 用户生成默认有效期天数；null 表示无期限 */
  defaultExpireDays: number | null;
  /** 是否允许用户选择「无期限」 */
  allowNeverExpire: boolean;
  /** 允许的最大有效期天数（null 表示不单独限制） */
  maxExpireDays: number | null;
}

export interface InvitePerson {
  avatarUrl: string | null;
  maskedName: string;
}

export type InvitePreviewResult =
  | { valid: false }
  | { valid: true; source: "admin"; inviter: null }
  | { valid: true; source: "user"; inviter: InvitePerson };

export interface UserInviteCodeItem {
  code: string;
  source: InviteCodeSource;
  status: InviteCodeStatus;
  createTime: string | null;
  expirationTime: string | null;
  useTime: string | null;
  revokedAt: string | null;
  usedBy: { id: number; name: string } | null;
}

export interface InvitedUserItem {
  id: number;
  name: string;
  avatarUrl: string | null;
  registerTime: string | null;
  inviteCode: string;
  source: InviteCodeSource;
}

export interface InvitedByInfo {
  source: InviteCodeSource;
  joinedAt: string | null;
  inviter: InvitePerson | null;
}

export interface InviteEligibilityStatus {
  isAdmin: boolean;
  whitelisted: boolean;
  quotaOverridden: boolean;
  enabled: boolean;
  canCreate: boolean;
  email: {
    required: boolean;
    verified: boolean;
    exempt: boolean;
    satisfied: boolean;
  };
  registerDays: {
    required: number;
    registeredDays: number;
    remainingDays: number;
    exempt: boolean;
    satisfied: boolean;
  };
  quota: {
    monthlyQuota: number;
    effectiveQuota: number;
    usedCount: number;
    remaining: number;
    overridden: boolean;
    satisfied: boolean;
  };
  blockedReason: string | null;
}

export interface UserInviteOverview {
  policy: InvitePolicySettings;
  isAdmin: boolean;
  eligibility: InviteEligibilityStatus;
  codes: UserInviteCodeItem[];
  invitedUsers: InvitedUserItem[];
  invitedBy: InvitedByInfo | null;
}

export interface AdminInviteCodeItem {
  code: string;
  source: InviteCodeSource;
  status: InviteCodeStatus;
  createTime: string | null;
  useTime: string | null;
  expirationTime: string | null;
  revokedAt: string | null;
  creator: { id: number; name: string; email: string } | null;
  usedBy: { id: number; name: string; email: string } | null;
  revokedBy: { id: number; name: string; email: string } | null;
}

export interface AdminInviteCodeListData {
  list: AdminInviteCodeItem[];
  total: number;
}

export interface AdminInviteRevokeResult {
  revoked: number;
  skipped: number;
}

export const INVITE_DAY_MS = 86_400_000;
export const INVITE_BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
export const MAX_INVITE_EXPIRE_DAYS = 3650;
export const MAX_ADMIN_INVITE_AMOUNT = 100;
export const MAX_INVITE_MONTHLY_QUOTA = 99;
export const MAX_INVITE_MIN_REGISTER_DAYS = 3650;
export const MAX_INVITE_QUOTA_OVERRIDE = 999;

export const DEFAULT_INVITE_POLICY: InvitePolicySettings = {
  enabled: true,
  requireVerifiedEmail: true,
  minRegisterDays: 30,
  monthlyQuota: 2,
  defaultExpireDays: 7,
  allowNeverExpire: true,
  maxExpireDays: null,
};

/**
 * 邀请人名称打码：按 Unicode 码点处理中文 / emoji。
 * 0 → ""，1 → "*"，2 → `${c0}***`，3+ → `${c0}***${last}`。
 */
export function maskInviterName(name: string): string {
  const chars = Array.from((name ?? "").trim());
  if (chars.length === 0) return "";
  if (chars.length === 1) return "*";
  if (chars.length === 2) return `${chars[0]}***`;
  return `${chars[0]}***${chars[chars.length - 1]}`;
}

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readIntInRange(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : fallback;
}

function readNullableIntInRange(
  value: unknown,
  min: number,
  max: number,
  fallback: number | null,
): number | null {
  if (value === null) return null;
  return readIntInRange(value, min, max, fallback as number);
}

/** 容错归一化 settings.invite_policy 中可能的历史脏数据。 */
export function normalizeInvitePolicy(raw: unknown): InvitePolicySettings {
  const input =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const allowNeverExpire = readBool(
    input.allowNeverExpire,
    DEFAULT_INVITE_POLICY.allowNeverExpire,
  );
  const maxExpireDays = readNullableIntInRange(
    input.maxExpireDays,
    1,
    MAX_INVITE_EXPIRE_DAYS,
    DEFAULT_INVITE_POLICY.maxExpireDays,
  );
  let defaultExpireDays = readNullableIntInRange(
    input.defaultExpireDays,
    1,
    MAX_INVITE_EXPIRE_DAYS,
    DEFAULT_INVITE_POLICY.defaultExpireDays,
  );

  if (!allowNeverExpire && defaultExpireDays === null) {
    defaultExpireDays = maxExpireDays ?? DEFAULT_INVITE_POLICY.defaultExpireDays;
  }
  if (
    defaultExpireDays !== null &&
    maxExpireDays !== null &&
    defaultExpireDays > maxExpireDays
  ) {
    defaultExpireDays = maxExpireDays;
  }

  return {
    enabled: readBool(input.enabled, DEFAULT_INVITE_POLICY.enabled),
    requireVerifiedEmail: readBool(
      input.requireVerifiedEmail,
      DEFAULT_INVITE_POLICY.requireVerifiedEmail,
    ),
    minRegisterDays: readIntInRange(
      input.minRegisterDays,
      0,
      MAX_INVITE_MIN_REGISTER_DAYS,
      DEFAULT_INVITE_POLICY.minRegisterDays,
    ),
    monthlyQuota: readIntInRange(
      input.monthlyQuota,
      0,
      MAX_INVITE_MONTHLY_QUOTA,
      DEFAULT_INVITE_POLICY.monthlyQuota,
    ),
    defaultExpireDays,
    allowNeverExpire,
    maxExpireDays,
  };
}

/** 返回错误文案；null 表示配置自洽可以保存。 */
export function validateInvitePolicy(policy: InvitePolicySettings): string | null {
  if (!policy.allowNeverExpire && policy.defaultExpireDays === null) {
    return "不允许无期限时，默认有效期不能设为无期限";
  }
  if (
    policy.defaultExpireDays !== null &&
    policy.maxExpireDays !== null &&
    policy.defaultExpireDays > policy.maxExpireDays
  ) {
    return "默认有效期不能大于最大有效期";
  }
  return null;
}

/**
 * 北京时间自然月范围：[当月 1 日 00:00:00+08, 次月 1 日 00:00:00+08)。
 * 返回真实 UTC 时刻的 Date，供数据库范围查询与单测断言。
 */
export function getBeijingMonthRange(now: Date): { start: Date; end: Date } {
  const shifted = new Date(now.getTime() + INVITE_BEIJING_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1) - INVITE_BEIJING_OFFSET_MS);
  const end = new Date(Date.UTC(year, month + 1, 1) - INVITE_BEIJING_OFFSET_MS);
  return { start, end };
}

function toTimeValue(value: Date | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

export interface InviteCodeStatusInput {
  code_user?: number | null;
  use_time?: Date | string | null;
  revoked_at?: Date | string | null;
  expiration_time?: Date | string | null;
}

/** 状态优先级：已撤销 > 已使用 > 已过期 > 有效。 */
export function deriveInviteCodeStatus(
  code: InviteCodeStatusInput,
  now: Date = new Date(),
): InviteCodeStatus {
  if (toTimeValue(code.revoked_at) !== null) return "revoked";
  if (
    (code.code_user !== null && code.code_user !== undefined) ||
    toTimeValue(code.use_time) !== null
  ) {
    return "used";
  }
  const expiration = toTimeValue(code.expiration_time);
  if (expiration !== null && expiration <= now.getTime()) return "expired";
  return "valid";
}

export interface InviteEligibilityInput {
  policy: InvitePolicySettings;
  now: Date;
  user: {
    email_verified: number;
    create_time: Date | string | null;
    permission?: {
      admin?: boolean;
      invite?: boolean;
      inviteQuota?: unknown;
    } | null;
  };
  usedCount: number;
}

export function evaluateInviteEligibility(
  input: InviteEligibilityInput,
): InviteEligibilityStatus {
  const { policy, now, user } = input;
  const isAdmin = user.permission?.admin === true;
  const whitelisted = user.permission?.invite === true;
  const overrideRaw = user.permission?.inviteQuota;
  const quotaOverridden =
    whitelisted &&
    typeof overrideRaw === "number" &&
    Number.isInteger(overrideRaw) &&
    overrideRaw >= 0 &&
    overrideRaw <= MAX_INVITE_QUOTA_OVERRIDE;
  const effectiveQuota = quotaOverridden
    ? (overrideRaw as number)
    : policy.monthlyQuota;

  const verified = Number(user.email_verified) === 1;
  const emailRequired = policy.requireVerifiedEmail;
  const emailExempt = whitelisted;
  const emailSatisfied = emailExempt || !emailRequired || verified;

  const createdAt = toTimeValue(user.create_time);
  const elapsedMs = createdAt === null ? 0 : Math.max(0, now.getTime() - createdAt);
  const registeredDays = Math.floor(elapsedMs / INVITE_DAY_MS);
  const minDays = policy.minRegisterDays;
  const registerDaysExempt = whitelisted;
  const registerDaysSatisfied =
    registerDaysExempt || minDays <= 0 || elapsedMs >= minDays * INVITE_DAY_MS;
  const remainingDays = registerDaysSatisfied
    ? 0
    : Math.max(0, Math.ceil((minDays * INVITE_DAY_MS - elapsedMs) / INVITE_DAY_MS));

  const usedCount = Math.max(0, Math.floor(Number(input.usedCount) || 0));
  const remaining = Math.max(0, effectiveQuota - usedCount);
  const quotaSatisfied = remaining > 0;

  const canCreate =
    policy.enabled && emailSatisfied && registerDaysSatisfied && quotaSatisfied;

  let blockedReason: string | null = null;
  if (!policy.enabled) {
    blockedReason = "用户自助邀请功能已关闭";
  } else if (!emailSatisfied) {
    blockedReason = "请先验证邮箱后再生成邀请码";
  } else if (!registerDaysSatisfied) {
    blockedReason = `注册满 ${minDays} 天后才能生成邀请码`;
  } else if (!quotaSatisfied) {
    blockedReason = "本月邀请额度已用完";
  }

  return {
    isAdmin,
    whitelisted,
    quotaOverridden,
    enabled: policy.enabled,
    canCreate,
    email: {
      required: emailRequired,
      verified,
      exempt: emailExempt,
      satisfied: emailSatisfied,
    },
    registerDays: {
      required: minDays,
      registeredDays,
      remainingDays,
      exempt: registerDaysExempt,
      satisfied: registerDaysSatisfied,
    },
    quota: {
      monthlyQuota: policy.monthlyQuota,
      effectiveQuota,
      usedCount,
      remaining,
      overridden: quotaOverridden,
      satisfied: quotaSatisfied,
    },
    blockedReason,
  };
}

export type InviteExpireResolution =
  | { ok: true; expireDays: number | null; expirationTime: Date | null }
  | { ok: false; message: string };

export interface ResolveInviteExpireInput {
  requestedExpireDays: number | null | undefined;
  policy: InvitePolicySettings;
  now?: Date;
}

export function resolveInviteExpireDays(
  input: ResolveInviteExpireInput,
): InviteExpireResolution {
  const { policy } = input;
  let requested = input.requestedExpireDays;
  if (requested === undefined) requested = policy.defaultExpireDays;

  if (requested === null) {
    if (!policy.allowNeverExpire) {
      return { ok: false, message: "当前不允许生成无期限邀请码" };
    }
    return { ok: true, expireDays: null, expirationTime: null };
  }

  if (
    typeof requested !== "number" ||
    !Number.isInteger(requested) ||
    requested < 1 ||
    requested > MAX_INVITE_EXPIRE_DAYS
  ) {
    return { ok: false, message: "有效期天数不合法" };
  }
  if (policy.maxExpireDays !== null && requested > policy.maxExpireDays) {
    return {
      ok: false,
      message: `有效期最长不能超过 ${policy.maxExpireDays} 天`,
    };
  }

  const now = input.now ?? new Date();
  return {
    ok: true,
    expireDays: requested,
    expirationTime: new Date(now.getTime() + requested * INVITE_DAY_MS),
  };
}

/** 前端有效期选项：受 defaultExpireDays / maxExpireDays / allowNeverExpire 约束。 */
export function buildInviteExpireOptions(
  policy: InvitePolicySettings,
): Array<number | null> {
  const candidates = new Set<number>();
  for (const day of [7, 30, 90]) candidates.add(day);
  if (typeof policy.defaultExpireDays === "number") {
    candidates.add(policy.defaultExpireDays);
  }
  if (typeof policy.maxExpireDays === "number") {
    candidates.add(policy.maxExpireDays);
  }
  const options = [...candidates]
    .filter(
      (day) =>
        day >= 1 &&
        day <= MAX_INVITE_EXPIRE_DAYS &&
        (policy.maxExpireDays === null || day <= policy.maxExpireDays),
    )
    .sort((a, b) => a - b);
  if (options.length === 0) {
    options.push(policy.maxExpireDays ?? DEFAULT_INVITE_POLICY.defaultExpireDays ?? 7);
  }
  return policy.allowNeverExpire ? [...options, null] : options;
}
