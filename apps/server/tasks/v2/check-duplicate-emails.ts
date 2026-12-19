import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { count, sql } from "drizzle-orm";
import { db, pool } from "../../common/database/connection.js";
import { user } from "../../common/database/schema/user.js";
import { maskEmail } from "../../common/tools/mask.js";
import { log } from "../../common/tools/logger.js";

export interface DuplicateEmailRow {
  email: string;
  total: number;
  userIDs: number[];
}

/**
 * 只读盘点：找出一个邮箱对应多个账号的历史数据。
 * 升级 0018 的 user.email / user.name 唯一约束前，用它确认历史数据已清干净。
 */
export async function findDuplicateEmails(): Promise<DuplicateEmailRow[]> {
  const rows = await db
    .select({
      email: user.email,
      total: count(),
      userIDs: sql<string>`GROUP_CONCAT(\`id\` ORDER BY \`id\`)`,
    })
    .from(user)
    .groupBy(user.email)
    .having(sql`COUNT(*) > 1`)
    .orderBy(user.email);

  return rows.map((row) => ({
    email: row.email,
    total: Number(row.total),
    userIDs: String(row.userIDs)
      .split(",")
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id)),
  }));
}

async function run(): Promise<void> {
  try {
    const duplicates = await findDuplicateEmails();
    if (duplicates.length === 0) {
      log.info("邮箱唯一性盘点完成：没有重复邮箱");
      return;
    }

    log.warn(`邮箱唯一性盘点：发现 ${duplicates.length} 个重复邮箱（只读，不会自动修改数据）`);
    for (const row of duplicates) {
      log.warn(
        {
          email: maskEmail(row.email),
          total: row.total,
          userIDs: row.userIDs,
        },
        "重复邮箱"
      );
    }
  } catch (error) {
    log.error(error, "邮箱唯一性盘点失败");
    process.exitCode = 1;
  } finally {
    setTimeout(() => void pool.end(), 500);
  }
}

const entryPath = process.argv[1];
const isDirectRun = (() => {
  if (!entryPath) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entryPath);
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  void run();
}
