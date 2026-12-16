import { mysqlTable, int, varchar, timestamp, index } from "drizzle-orm/mysql-core";

export const inviteCode = mysqlTable(
  "invite_code",
  {
    code: varchar({ length: 100 }).notNull().primaryKey(),
    code_user: int(),
    code_creator: int(),
    /** admin = 管理员后台签发；user = 个人中心用户自助生成 */
    source: varchar({ length: 16 }).notNull().default("admin"),
    create_time: timestamp({ mode: "date" }).defaultNow(),
    use_time: timestamp({ mode: "date" }),
    expiration_time: timestamp({ mode: "date" }),
    revoked_at: timestamp({ mode: "date" }),
    revoked_by: int(),
  },
  (table) => [
    index("idx_invite_code_creator").on(table.code_creator, table.create_time),
    index("idx_invite_code_user").on(table.code_user),
  ],
);
