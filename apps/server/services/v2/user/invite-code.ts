import { randomBytes } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  lt,
  or,
} from "drizzle-orm";
import {
  INVITE_DAY_MS,
  MAX_ADMIN_INVITE_AMOUNT,
  MAX_INVITE_EXPIRE_DAYS,
  deriveInviteCodeStatus,
  evaluateInviteEligibility,
  getBeijingMonthRange,
  maskInviterName,
  resolveInviteExpireDays,
} from "@lavaanime/shared";
import type {
  InviteCodeSource,
  InvitePerson,
  InvitePreviewResult,
  InvitedByInfo,
  InvitedUserItem,
  UserInviteCodeItem,
  UserInviteOverview,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { inviteCode } from "../../../common/database/schema/invite-code.js";
import { user } from "../../../common/database/schema/user.js";
import { withDeadlockRetry } from "../../../common/database/retry.js";
import { parseJsonField } from "../../../common/tools/parse-json-field.js";
import { SlidingWindowRateLimiter } from "../../../common/tools/sliding-window-rate-limit.js";
import { findUsersByIDs } from "./user.js";
import { getInvitePolicy } from "./invite-policy.js";

export class InviteActionError extends Error {
  readonly statusCode: 400 | 403;

  constructor(message: string, statusCode: 400 | 403 = 400) {
    super(message);
    this.name = "InviteActionError";
    this.statusCode = statusCode;
  }
}

export class InviteRateLimitError extends Error {
  readonly retryAfter: number;

  constructor(retryAfter: number, message = "请求过于频繁，请稍后再试") {
    super(message);
    this.name = "InviteRateLimitError";
    this.retryAfter = Math.max(1, Math.ceil(retryAfter));
  }
}

export const INVITE_PREVIEW_RATE_LIMIT = { windowMs: 60_000, max: 30 } as const;
export const INVITE_CREATE_RATE_LIMIT = { windowMs: 60_000, max: 10 } as const;

const invitePreviewLimiter = new SlidingWindowRateLimiter(INVITE_PREVIEW_RATE_LIMIT);
const inviteCreateLimiter = new SlidingWindowRateLimiter(INVITE_CREATE_RATE_LIMIT);

export function resetInvitePreviewRateLimit(key?: string): void {
  invitePreviewLimiter.reset(key);
}

export function resetInviteCreateRateLimit(key?: string): void {
  inviteCreateLimiter.reset(key);
}

const INVITE_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const INVITE_CODE_LENGTH = 12;
/** 256 以内最大的 36 的倍数，拒绝采样避免取模偏差 */
const MAX_UNBIASED_BYTE = 256 - (256 % INVITE_CODE_ALPHABET.length);

/** 使用密码学随机源生成 12 位 A-Z0-9 邀请码。 */
export function generateInviteCode(): string {
  let result = "";
  while (result.length < INVITE_CODE_LENGTH) {
    const bytes = randomBytes(INVITE_CODE_LENGTH - result.length + 4);
    for (const byte of bytes) {
      if (byte >= MAX_UNBIASED_BYTE) continue;
      result += INVITE_CODE_ALPHABET[byte % INVITE_CODE_ALPHABET.length];
      if (result.length === INVITE_CODE_LENGTH) break;
    }
  }
  return result;
}

function isDuplicateEntryError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const candidate = current as {
      errno?: unknown;
      code?: unknown;
      cause?: unknown;
    };
    if (
      candidate.errno === 1062 ||
      candidate.code === "ER_DUP_ENTRY" ||
      candidate.code === "ER_DUP_KEY"
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

interface InsertExecutor {
  insert: typeof db.insert;
}

async function insertGeneratedInviteCode(
  executor: InsertExecutor,
  base: Omit<typeof inviteCode.$inferInsert, "code">,
): Promise<string> {
  let code = generateInviteCode();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await executor.insert(inviteCode).values({ ...base, code });
      return code;
    } catch (error) {
      if (!isDuplicateEntryError(error) || attempt === 7) throw error;
      code = generateInviteCode();
    }
  }
  throw new Error("生成邀请码失败");
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function extractAvatarUrl(data: unknown): string | null {
  const parsed = parseJsonField(data);
  const avatar = parsed?.avatar;
  if (typeof avatar === "string" && avatar) return avatar;
  if (avatar && typeof avatar === "object") {
    const url = (avatar as { url?: unknown }).url;
    if (typeof url === "string" && url) return url;
  }
  return null;
}

function parsePermission(data: unknown): {
  admin?: boolean;
  invite?: boolean;
  inviteQuota?: unknown;
} | undefined {
  const parsed = parseJsonField(data);
  const permission = parsed?.permission;
  if (permission && typeof permission === "object" && !Array.isArray(permission)) {
    return permission as { admin?: boolean; invite?: boolean; inviteQuota?: unknown };
  }
  return undefined;
}

export async function saveInviteCode(
  code: string,
  creator: number,
  expirationTime?: Date | null,
  source: InviteCodeSource = "admin",
): Promise<void> {
  if (!code) throw new Error("未提供 inviteCode!");
  await db.insert(inviteCode).values({
    code,
    code_creator: creator,
    source,
    create_time: new Date(),
    expiration_time: expirationTime ?? null,
  });
}

interface InviteTestResult {
  real: boolean;
  expired: boolean | null;
  used: boolean | null;
  revoked: boolean | null;
}

export async function testInviteCode(code: string): Promise<InviteTestResult> {
  if (!code) throw new Error("未提供 inviteCode!");
  const rows = await db
    .select()
    .from(inviteCode)
    .where(eq(inviteCode.code, code));

  if (!rows.length) {
    return { real: false, expired: null, used: null, revoked: null };
  }

  const row = rows[0];
  const expired =
    row.expiration_time !== null && row.expiration_time.getTime() <= Date.now();
  const used = row.use_time !== null || row.code_user !== null;
  const revoked = row.revoked_at !== null;
  return { real: true, expired, used, revoked };
}

export async function useInviteCode(code: string, userId: number): Promise<boolean> {
  if (!code || !userId) throw new Error("参数缺失");

  const now = new Date();
  const [result] = await db
    .update(inviteCode)
    .set({ code_user: userId, use_time: now })
    .where(
      and(
        eq(inviteCode.code, code),
        isNull(inviteCode.code_user),
        isNull(inviteCode.use_time),
        isNull(inviteCode.revoked_at),
        or(isNull(inviteCode.expiration_time), gt(inviteCode.expiration_time, now)),
      ),
    );

  if (Number(result.affectedRows) === 0) {
    throw new Error("使用邀请码后验证失败");
  }
  return true;
}

interface InviteCodeRecord {
  code: string;
  source: InviteCodeSource;
  status: ReturnType<typeof deriveInviteCodeStatus>;
  codeUser: string | null;
  codeCreator: string | null;
  createTime: Date | null;
  useTime: Date | null;
  expirationTime: Date | null;
}

export async function getUserInviteCodes(userID: number): Promise<InviteCodeRecord[]> {
  if (!userID) throw new Error("no id");

  const rows = await db
    .select()
    .from(inviteCode)
    .where(eq(inviteCode.code_creator, userID));

  if (rows.length === 0) return [];

  const ids = rows
    .flatMap((row) => [row.code_user, row.code_creator])
    .filter((id): id is number => typeof id === "number" && id > 0);
  const users = await findUsersByIDs(ids);
  const now = new Date();

  return rows.map((inv) => ({
    code: inv.code,
    source: inv.source === "user" ? "user" : "admin",
    status: deriveInviteCodeStatus(inv, now),
    codeUser: inv.code_user ? users.get(inv.code_user)?.name ?? null : null,
    codeCreator: inv.code_creator ? users.get(inv.code_creator)?.name ?? null : null,
    createTime: inv.create_time,
    useTime: inv.use_time,
    expirationTime: inv.expiration_time,
  }));
}

export async function getUserInviteOverview(
  userID: number,
): Promise<UserInviteOverview> {
  if (!userID) throw new Error("no id");

  const [userRow] = await db
    .select({
      id: user.id,
      email_verified: user.email_verified,
      create_time: user.create_time,
      data: user.data,
    })
    .from(user)
    .where(eq(user.id, userID))
    .limit(1);
  if (!userRow) throw new Error("用户不存在");

  const policy = await getInvitePolicy();
  const now = new Date();
  const { start, end } = getBeijingMonthRange(now);

  const monthCodes = await db
    .select({ code: inviteCode.code })
    .from(inviteCode)
    .where(
      and(
        eq(inviteCode.code_creator, userID),
        eq(inviteCode.source, "user"),
        gte(inviteCode.create_time, start),
        lt(inviteCode.create_time, end),
      ),
    );

  const permission = parsePermission(userRow.data);
  const eligibility = evaluateInviteEligibility({
    policy,
    now,
    user: {
      email_verified: userRow.email_verified,
      create_time: userRow.create_time,
      permission,
    },
    usedCount: monthCodes.length,
  });

  const codeRows = await db
    .select()
    .from(inviteCode)
    .where(eq(inviteCode.code_creator, userID))
    .orderBy(desc(inviteCode.create_time), asc(inviteCode.code));

  const usedIDs = codeRows
    .map((row) => row.code_user)
    .filter((id): id is number => typeof id === "number" && id > 0);
  const usedUsers = await findUsersByIDs(usedIDs);

  const codes: UserInviteCodeItem[] = codeRows.map((row) => {
    const source: InviteCodeSource = row.source === "user" ? "user" : "admin";
    const usedUser = row.code_user ? usedUsers.get(row.code_user) : undefined;
    return {
      code: row.code,
      source,
      status: deriveInviteCodeStatus(row, now),
      createTime: toIso(row.create_time),
      expirationTime: toIso(row.expiration_time),
      useTime: toIso(row.use_time),
      revokedAt: toIso(row.revoked_at),
      usedBy: row.code_user
        ? { id: row.code_user, name: usedUser?.name ?? "未知用户" }
        : null,
    };
  });

  const invitedRows = await db
    .select({
      code: inviteCode.code,
      source: inviteCode.source,
      codeUser: inviteCode.code_user,
      useTime: inviteCode.use_time,
      userId: user.id,
      name: user.name,
      data: user.data,
      createTime: user.create_time,
    })
    .from(inviteCode)
    .innerJoin(user, eq(inviteCode.code_user, user.id))
    .where(
      and(
        eq(inviteCode.code_creator, userID),
        isNotNull(inviteCode.code_user),
      ),
    )
    .orderBy(desc(inviteCode.use_time), desc(inviteCode.create_time));

  const invitedUsers: InvitedUserItem[] = invitedRows.map((row) => ({
    id: row.userId,
    name: row.name,
    avatarUrl: extractAvatarUrl(row.data),
    registerTime: toIso(row.createTime ?? row.useTime),
    inviteCode: row.code,
    source: row.source === "user" ? "user" : "admin",
  }));

  const [usedCodeRow] = await db
    .select()
    .from(inviteCode)
    .where(eq(inviteCode.code_user, userID))
    .orderBy(desc(inviteCode.use_time), desc(inviteCode.create_time))
    .limit(1);

  let invitedBy: InvitedByInfo | null = null;
  if (usedCodeRow) {
    const source: InviteCodeSource = usedCodeRow.source === "user" ? "user" : "admin";
    const joinedAt = toIso(usedCodeRow.use_time ?? usedCodeRow.create_time);
    if (source === "admin") {
      invitedBy = { source: "admin", joinedAt, inviter: null };
    } else {
      let inviter: InvitePerson | null = null;
      if (usedCodeRow.code_creator) {
        const [creatorRow] = await db
          .select({ name: user.name, data: user.data })
          .from(user)
          .where(eq(user.id, usedCodeRow.code_creator))
          .limit(1);
        if (creatorRow) {
          inviter = {
            avatarUrl: extractAvatarUrl(creatorRow.data),
            maskedName: maskInviterName(creatorRow.name),
          };
        }
      }
      invitedBy = { source: "user", joinedAt, inviter };
    }
  }

  return {
    policy,
    isAdmin: eligibility.isAdmin,
    eligibility,
    codes,
    invitedUsers,
    invitedBy,
  };
}

export async function previewInviteCode(
  code: string,
  clientIp?: string | null,
): Promise<InvitePreviewResult> {
  const key = (clientIp ?? "").trim() || "unknown";
  const rate = invitePreviewLimiter.check(key);
  if (!rate.allowed) {
    throw new InviteRateLimitError(rate.retryAfter, "查询过于频繁，请稍后再试");
  }

  const [row] = await db
    .select()
    .from(inviteCode)
    .where(eq(inviteCode.code, code))
    .limit(1);
  if (!row) return { valid: false };

  const now = new Date();
  if (deriveInviteCodeStatus(row, now) !== "valid") return { valid: false };

  if (row.source !== "user") {
    return { valid: true, source: "admin", inviter: null };
  }

  let inviter: InvitePerson = { avatarUrl: null, maskedName: "***" };
  if (row.code_creator) {
    const [creatorRow] = await db
      .select({ name: user.name, data: user.data })
      .from(user)
      .where(eq(user.id, row.code_creator))
      .limit(1);
    if (creatorRow) {
      inviter = {
        avatarUrl: extractAvatarUrl(creatorRow.data),
        maskedName: maskInviterName(creatorRow.name),
      };
    }
  }
  return { valid: true, source: "user", inviter };
}

export interface CreateInviteCodesInput {
  actor: {
    id: number;
    data?: {
      permission?: { admin?: boolean };
      [key: string]: unknown;
    } | null;
  };
  amount?: number;
  expireDays?: number | null;
  expirationTime?: number | null;
}

export interface CreatedInviteCode {
  code: string;
  expirationTime: Date | null;
}

/** 管理员批量签发（source=admin，不受用户月度额度与规则限制）。 */
async function createAdminInviteCodes(
  input: CreateInviteCodesInput,
): Promise<CreatedInviteCode[]> {
  const amount = input.amount ?? 1;
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_ADMIN_INVITE_AMOUNT) {
    throw new InviteActionError(
      `生成数量需为 1~${MAX_ADMIN_INVITE_AMOUNT} 的整数`,
      400,
    );
  }

  const now = new Date();
  let expirationTime: Date | null = null;
  if (input.expirationTime !== undefined && input.expirationTime !== null) {
    if (
      typeof input.expirationTime !== "number" ||
      !Number.isFinite(input.expirationTime) ||
      input.expirationTime <= 0
    ) {
      throw new InviteActionError("失效时间不合法", 400);
    }
    expirationTime = new Date(input.expirationTime);
  } else if (input.expireDays !== undefined) {
    if (input.expireDays === null) {
      expirationTime = null;
    } else if (
      Number.isInteger(input.expireDays) &&
      input.expireDays >= 1 &&
      input.expireDays <= MAX_INVITE_EXPIRE_DAYS
    ) {
      expirationTime = new Date(now.getTime() + input.expireDays * INVITE_DAY_MS);
    } else {
      throw new InviteActionError("有效期天数不合法", 400);
    }
  }

  const created: CreatedInviteCode[] = [];
  for (let i = 0; i < amount; i += 1) {
    const code = await insertGeneratedInviteCode(db, {
      code_creator: input.actor.id,
      source: "admin",
      create_time: now,
      expiration_time: expirationTime,
    });
    created.push({ code, expirationTime });
  }
  return created;
}

/** 普通用户自助生成（source=user，受规则门控与北京时间自然月额度约束）。 */
async function createUserSelfInviteCode(
  input: CreateInviteCodesInput,
): Promise<CreatedInviteCode[]> {
  if (input.amount !== undefined && input.amount !== 1) {
    throw new InviteActionError("普通用户每次只能生成 1 个邀请码", 400);
  }
  if (input.expirationTime !== undefined) {
    throw new InviteActionError("普通用户不支持自定义时间戳，请使用 expireDays", 400);
  }

  const rate = inviteCreateLimiter.check(String(input.actor.id));
  if (!rate.allowed) {
    throw new InviteRateLimitError(rate.retryAfter, "生成邀请码过于频繁，请稍后再试");
  }

  const policy = await getInvitePolicy();

  return withDeadlockRetry(
    () =>
      db.transaction(async (tx) => {
        const [freshUser] = await tx
          .select({
            id: user.id,
            email_verified: user.email_verified,
            create_time: user.create_time,
            data: user.data,
          })
          .from(user)
          .where(eq(user.id, input.actor.id))
          .for("update");
        if (!freshUser) {
          throw new InviteActionError("用户不存在", 400);
        }

        const now = new Date();
        const { start, end } = getBeijingMonthRange(now);
        const monthRows = await tx
          .select({ code: inviteCode.code })
          .from(inviteCode)
          .where(
            and(
              eq(inviteCode.code_creator, freshUser.id),
              eq(inviteCode.source, "user"),
              gte(inviteCode.create_time, start),
              lt(inviteCode.create_time, end),
            ),
          )
          .for("update");

        const eligibility = evaluateInviteEligibility({
          policy,
          now,
          user: {
            email_verified: freshUser.email_verified,
            create_time: freshUser.create_time,
            permission: parsePermission(freshUser.data),
          },
          usedCount: monthRows.length,
        });
        if (!eligibility.canCreate) {
          throw new InviteActionError(
            eligibility.blockedReason ?? "当前无法生成邀请码",
            403,
          );
        }

        const resolution = resolveInviteExpireDays({
          requestedExpireDays: input.expireDays,
          policy,
          now,
        });
        if (!resolution.ok) {
          throw new InviteActionError(resolution.message, 400);
        }

        const code = await insertGeneratedInviteCode(tx, {
          code_creator: freshUser.id,
          source: "user",
          create_time: now,
          expiration_time: resolution.expirationTime,
        });
        return [{ code, expirationTime: resolution.expirationTime }];
      }),
    { label: "invite-create" },
  );
}

export async function createInviteCodes(
  input: CreateInviteCodesInput,
): Promise<CreatedInviteCode[]> {
  const isAdmin = input.actor.data?.permission?.admin === true;
  const isUserSelfRequest =
    !isAdmin ||
    (input.expireDays !== undefined &&
      input.amount === undefined &&
      input.expirationTime === undefined);
  if (isUserSelfRequest) {
    return createUserSelfInviteCode(input);
  }
  return createAdminInviteCodes(input);
}

export async function revokeUserInviteCode(
  userID: number,
  code: string,
): Promise<void> {
  if (!userID || !code) throw new Error("参数缺失");

  const now = new Date();
  const [result] = await db
    .update(inviteCode)
    .set({ revoked_at: now, revoked_by: userID })
    .where(
      and(
        eq(inviteCode.code, code),
        eq(inviteCode.code_creator, userID),
        isNull(inviteCode.revoked_at),
        isNull(inviteCode.code_user),
        isNull(inviteCode.use_time),
      ),
    );
  if (Number(result.affectedRows) === 0) {
    throw new InviteActionError("邀请码不存在、已使用或已撤销，无法撤销", 400);
  }
}
