import { mysqlTable, int, timestamp, index } from "drizzle-orm/mysql-core";

/**
 * 在线人数低频采样快照。
 *
 * 心跳与在线状态本身只存在内存里，不写库；这里每 5 分钟落一条聚合数字，
 * 供管理后台画 24 小时趋势。超过 30 天的行会被定时清理，
 * 历史最高峰值另外持久化在 settings（presence_all_time_peak），不会随清理丢失。
 */
export const presenceSnapshot = mysqlTable(
  "presence_snapshot",
  {
    id: int().notNull().autoincrement().primaryKey(),
    recorded_at: timestamp({ mode: "date" }).notNull().defaultNow(),
    total_online: int().notNull().default(0),
    logged_in_users: int().notNull().default(0),
    guests: int().notNull().default(0),
    playing_users: int().notNull().default(0),
    active_animes: int().notNull().default(0),
  },
  (table) => [index("idx_presence_snapshot_recorded").on(table.recorded_at)]
);
