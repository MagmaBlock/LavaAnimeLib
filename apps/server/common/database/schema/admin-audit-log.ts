import {
  mysqlTable,
  int,
  varchar,
  text,
  timestamp,
  index,
} from "drizzle-orm/mysql-core";

/**
 * 管理后台操作审计。
 *
 * 只记录管理端写操作；operator_id = 0 表示系统任务（如 pnpm sync 自动识别）。
 * before_json / after_json 存 JSON 字符串，保留可读的前后摘要。
 */
export const adminAuditLog = mysqlTable(
  "admin_audit_log",
  {
    id: int().notNull().autoincrement().primaryKey(),
    operator_id: int().notNull(),
    action: varchar({ length: 32 }).notNull(),
    target_type: varchar({ length: 32 }).notNull(),
    target_id: int(),
    before_json: text(),
    after_json: text(),
    created_at: timestamp({ mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_admin_audit_target").on(table.target_type, table.target_id),
    index("idx_admin_audit_operator").on(table.operator_id),
    index("idx_admin_audit_created").on(table.created_at),
  ],
);
