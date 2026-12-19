import { db } from "../../common/database/connection.js";
import { user } from "../../common/database/schema/user.js";

/** 测试用直接插入账号，替代已删除的 services/v2/user/user.ts#createUser。 */
export async function insertTestUser(
  email: string,
  password: string,
  name: string,
): Promise<number> {
  const result = await db.insert(user).values({ email, password, name });
  return Number(result[0].insertId);
}
