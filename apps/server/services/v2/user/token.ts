import { randomBytes } from "crypto";
import { db } from "../../../common/database/connection.js";
import { token } from "../../../common/database/schema/token.js";
import { eq, and, ne } from "drizzle-orm";
import cache from "../../../common/cache.js";

/**
 * 用 CSPRNG 生成 256 bit 随机会话 token（base64url，43 字符）。
 * 旧实现是「时间戳 × 两个 Math.random()」再 sha256，熵依赖 Math.random，不适合做会话凭据。
 */
export function createToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function saveToken(tokenStr: string, userID: number, expirationTime: Date): Promise<void> {
  if (!tokenStr || !userID || !expirationTime) throw new Error("参数错误");

  await db.insert(token).values({
    token: tokenStr,
    user: userID,
    expiration_time: expirationTime,
  });
}

const tokenCache = cache.token;

export async function useToken(tokenStr: string): Promise<number | false> {
  if (!tokenStr) return false;

  if (tokenCache[tokenStr]) {
    if (tokenCache[tokenStr].expirationTime > new Date()) {
      return tokenCache[tokenStr].user;
    } else {
      return false;
    }
  }

  const rows = await db
    .select()
    .from(token)
    .where(eq(token.token, tokenStr));

  if (rows[0]) {
    if (rows[0].status === 1 && rows[0].expiration_time > new Date()) {
      tokenCache[rows[0].token] = {
        user: rows[0].user,
        expirationTime: new Date(rows[0].expiration_time),
      };
      return rows[0].user;
    } else {
      return false;
    }
  } else {
    return false;
  }
}

export async function removeToken(tokenStr: string, all = false): Promise<boolean> {
  if (!tokenStr) throw new Error("缺失参数");

  const userID = await useToken(tokenStr);
  if (userID) {
    if (all) {
      Object.keys(tokenCache).forEach((cacheKey) => {
        if (tokenCache[cacheKey].user === userID) {
          delete tokenCache[cacheKey];
        }
      });
      await db.update(token).set({ status: 0 }).where(eq(token.user, userID));
      return true;
    } else {
      delete tokenCache[tokenStr];
      await db
        .update(token)
        .set({ status: 0 })
        .where(and(eq(token.user, userID), eq(token.token, tokenStr)));
      return true;
    }
  } else {
    return false;
  }
}

function clearUserTokenCache(userID: number, keepToken?: string): void {
  Object.keys(tokenCache).forEach((cacheKey) => {
    if (tokenCache[cacheKey]?.user === userID && cacheKey !== keepToken) {
      delete tokenCache[cacheKey];
    }
  });
}

/**
 * 踢掉某个用户的全部登录设备（重置密码、未验证邮箱首次验证码登录）。
 * 返回实际失效的 token 行数，便于测试断言。
 */
export async function removeAllTokens(userID: number): Promise<number> {
  if (!userID) throw new Error("参数错误");
  clearUserTokenCache(userID);
  const [result] = await db
    .update(token)
    .set({ status: 0 })
    .where(and(eq(token.user, userID), eq(token.status, 1)));
  return Number(result.affectedRows ?? 0);
}

/**
 * 踢掉除当前 token 以外的其他设备（当前会话保持登录）。
 */
export async function removeOtherTokens(
  currentToken: string,
  userID: number
): Promise<number> {
  if (!currentToken || !userID) throw new Error("参数错误");
  clearUserTokenCache(userID, currentToken);
  const [result] = await db
    .update(token)
    .set({ status: 0 })
    .where(
      and(
        eq(token.user, userID),
        eq(token.status, 1),
        ne(token.token, currentToken)
      )
    );
  return Number(result.affectedRows ?? 0);
}
