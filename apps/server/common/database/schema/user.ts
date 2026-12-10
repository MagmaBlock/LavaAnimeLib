import { mysqlTable, int, varchar, timestamp, tinyint, index } from "drizzle-orm/mysql-core";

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
  // 只加普通索引：历史数据可能存在重复邮箱，唯一索引会让启动迁移直接失败。
  // 唯一性由注册/换绑接口在应用层保证，盘点确认无重复后再单独补 uk_user_email。
  (table) => [index("idx_user_email").on(table.email)]
);
