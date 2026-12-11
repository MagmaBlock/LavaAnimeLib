import { mysqlTable, int, varchar, timestamp, tinyint, index } from "drizzle-orm/mysql-core";

export const token = mysqlTable(
  "token",
  {
    token: varchar({ length: 256 }).notNull().primaryKey(),
    user: int().notNull(),
    create_time: timestamp({ mode: "date" }).notNull().defaultNow(),
    expiration_time: timestamp({ mode: "date" }).notNull().defaultNow(),
    status: tinyint().notNull().default(1),
  },
  // 按用户批量失效（重置密码 / 验证码登录踢设备）会走 user 条件，避免全表扫。
  (table) => [index("idx_token_user").on(table.user)]
);
