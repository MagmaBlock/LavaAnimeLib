import type { User, UserRow } from "../../../types/models.js";
import cache from "../../../common/cache.js";
import { db } from "../../../common/database/connection.js";
import { user } from "../../../common/database/schema/user.js";
import { eq, inArray, or } from "drizzle-orm";
import {
  getDuplicateEntryKey,
  isDuplicateEntryError,
} from "../../../common/database/duplicate-entry.js";

export async function findUser(account: string): Promise<User | false> {
  const rows = await db
    .select()
    .from(user)
    .where(or(eq(user.email, account), eq(user.name, account)));
  if (rows.length) {
    return dbUserParser(rows[0]);
  }
  return false;
}

export async function findUserByID(userID: number): Promise<User | false> {
  if (!userID) return false;

  if (cache.user?.[userID]) {
    return dbUserParser(cache.user[userID] as unknown as UserRow);
  }

  const rows = await db.select().from(user).where(eq(user.id, userID));
  if (rows[0]) {
    if (!cache.user) cache.user = {};
    cache.user[userID] = {
      ...rows[0],
      expirationTime: new Date(Date.now() + 1000 * 60 * 5),
    };
    return dbUserParser(rows[0]);
  } else {
    return false;
  }
}

export interface UserBrief {
  id: number;
  name: string;
  avatarUrl: string | null;
  isAdmin: boolean;
}

interface UserBriefData {
  avatar?: { url?: string } | string | null;
  permission?: { admin?: boolean };
}

/**
 * 批量取用户展示信息（在线列表用）。一次 IN 查询，显式选列，不读取 password。
 */
export async function findUsersByIDs(ids: number[]): Promise<Map<number, UserBrief>> {
  const result = new Map<number, UserBrief>();
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (unique.length === 0) return result;

  const rows = await db
    .select({ id: user.id, name: user.name, data: user.data })
    .from(user)
    .where(inArray(user.id, unique));

  for (const row of rows) {
    let data: UserBriefData | null = null;
    try {
      data = JSON.parse(row.data ?? "null") as UserBriefData | null;
    } catch {
      data = null;
    }
    const avatar = data?.avatar;
    result.set(row.id, {
      id: row.id,
      name: row.name,
      avatarUrl:
        typeof avatar === "object" && avatar ? avatar.url ?? null : typeof avatar === "string" ? avatar : null,
      isAdmin: Boolean(data?.permission?.admin),
    });
  }

  return result;
}

export async function checkEmailExists(email: string): Promise<boolean> {
  const rows = await db
    .select()
    .from(user)
    .where(eq(user.email, email));
  return rows.length > 0;
}

/** 一个邮箱理论上只对应一个账号；历史上可能重复，所以返回数组由调用方判断。 */
export async function findUsersByEmail(email: string): Promise<User[]> {
  const rows = await db.select().from(user).where(eq(user.email, email));
  return rows.map(dbUserParser);
}

/**
 * 标记邮箱验证状态。必须清 cache.user，否则 req.user 会拿着旧值最多 5 分钟。
 */
export async function setEmailVerified(
  userID: number,
  verified: boolean
): Promise<void> {
  await db
    .update(user)
    .set({
      email_verified: verified ? 1 : 0,
      email_verified_at: verified ? new Date() : null,
    })
    .where(eq(user.id, userID));
  delete cache.user[userID];
}

export type UserUniqueField = "email" | "name";

/** 写 user.email / user.name 撞上数据库唯一约束时的业务冲突错误。 */
export class UserConflictError extends Error {
  readonly field: UserUniqueField;

  constructor(field: UserUniqueField) {
    super(
      field === "email"
        ? "该邮箱已被注册"
        : "昵称已存在，请更换一个",
    );
    this.name = "UserConflictError";
    this.field = field;
  }
}

/**
 * 把数据库唯一键冲突映射到 user 的业务字段。
 * 只识别本表的 uq_user_email / uq_user_name，其他冲突返回 null 交给上层处理。
 */
export function resolveUserDuplicateField(
  error: unknown,
): UserUniqueField | null {
  if (!isDuplicateEntryError(error)) return null;
  const key = getDuplicateEntryKey(error);
  if (!key) return null;
  if (key === "uq_user_email" || key.endsWith("_email")) return "email";
  if (key === "uq_user_name" || key.endsWith("_name")) return "name";
  return null;
}

/**
 * 换绑邮箱。调用方负责在此之前做重名检查；并发请求仍可能撞唯一约束，
 * 这里统一转成 UserConflictError 交给上层返回 4xx。
 */
export async function updateUserEmail(
  userID: number,
  email: string
): Promise<void> {
  try {
    await db.update(user).set({ email }).where(eq(user.id, userID));
  } catch (error) {
    // 该 UPDATE 只改 email，撞唯一键只可能是 uq_user_email；即使错误文本格式变化也要兜住
    if (isDuplicateEntryError(error)) {
      throw new UserConflictError("email");
    }
    throw error;
  }
  delete cache.user[userID];
}

export async function checkNameExists(name: string): Promise<boolean> {
  const rows = await db
    .select()
    .from(user)
    .where(eq(user.name, name));
  return rows.length > 0;
}

export async function updateUserName(userID: number, name: string): Promise<void> {
  try {
    await db.update(user).set({ name }).where(eq(user.id, userID));
  } catch (error) {
    // 该 UPDATE 只改 name，撞唯一键只可能是 uq_user_name
    if (isDuplicateEntryError(error)) {
      throw new UserConflictError("name");
    }
    throw error;
  }
  delete cache.user[userID];
}

export function dbUserParser(userData: UserRow): User {
  try {
    const data = JSON.parse(userData.data ?? "null") as User["data"];
    const settings = JSON.parse(userData.settings ?? "null") as User["settings"];
    return { ...userData, data, settings };
  } catch {
    return { ...userData, data: null, settings: null };
  }
}
