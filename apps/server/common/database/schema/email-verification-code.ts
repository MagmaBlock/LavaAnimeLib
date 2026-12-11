import {
  mysqlTable,
  int,
  varchar,
  timestamp,
  tinyint,
  index,
} from "drizzle-orm/mysql-core";

/**
 * 邮箱验证码。
 *
 * 这张表同时承担两个职责：
 * 1. 存验证码（salt + sha256(code)），一个用途只认最新一条未消费、未过期的行；
 * 2. 当发信账本用，按 created_at 计数实现冷却 / 小时 / 日限额，不再单独建限流表。
 *
 * 追加式写入：发新码不删旧码，旧码因为不是"最新一条"而天然失效，行本身留作审计与计数。
 */
export const emailVerificationCode = mysqlTable(
  "email_verification_code",
  {
    id: int().notNull().autoincrement().primaryKey(),
    /** 验证码发送到的邮箱（归一化后的小写地址） */
    email: varchar({ length: 100 }).notNull(),
    /** login / reset_password / verify_email / change_email_old / change_email_new */
    purpose: varchar({ length: 32 }).notNull(),
    /** 该验证码属于哪个账号；邮箱不存在时为 null，用于统一限流与响应耗时 */
    user_id: int(),
    /** 换绑流程：这次验证最终要换到哪个邮箱（change_email_old 时用来标识目标，供重发校验） */
    target_email: varchar({ length: 100 }),
    code_hash: varchar({ length: 128 }).notNull(),
    salt: varchar({ length: 32 }).notNull(),
    attempts: tinyint().notNull().default(0),
    consumed_at: timestamp({ mode: "date" }),
    expires_at: timestamp({ mode: "date" }).notNull(),
    created_at: timestamp({ mode: "date" }).notNull().defaultNow(),
    request_ip: varchar({ length: 64 }),
  },
  (table) => [
    index("idx_evc_email_purpose_created").on(
      table.email,
      table.purpose,
      table.created_at
    ),
    index("idx_evc_user_purpose").on(table.user_id, table.purpose),
    index("idx_evc_created").on(table.created_at),
  ]
);
