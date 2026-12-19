import { mysqlTable, int, varchar, timestamp, tinyint, uniqueIndex } from "drizzle-orm/mysql-core";

export const user = mysqlTable(
  "user",
  {
    id: int().notNull().autoincrement().primaryKey(),
    email: varchar({ length: 100 }).notNull(),
    name: varchar({ length: 100 }).notNull(),
    password: varchar({ length: 255 }).notNull(),
    /** 邮箱是否已验证：0 未验证 / 1 已验证。历史数据一律为 0。 */
    email_verified: tinyint().notNull().default(0),
    email_verified_at: timestamp({ mode: "date" }),
    create_time: timestamp({ mode: "date" }).defaultNow(),
    data: varchar({ length: 2048 }),
    settings: varchar({ length: 2048 }),
  },
  // email / name 在数据库层做唯一约束（utf8mb4 下 100 字符远低于索引键长上限）；
  // 并发注册或改名撞唯一键时由服务层识别 ER_DUP_ENTRY 并转成业务 4xx。
  (table) => [
    uniqueIndex("uq_user_email").on(table.email),
    uniqueIndex("uq_user_name").on(table.name),
  ]
);
