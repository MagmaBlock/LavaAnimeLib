import {
  mysqlTable,
  int,
  varchar,
  text,
  timestamp,
  boolean,
  json,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const seasonVoteOption = mysqlTable(
  "season_vote_option",
  {
    id: int().notNull().autoincrement().primaryKey(),
    pollId: int("poll_id").notNull(),
    // 自定义作品没有 Bangumi ID；MySQL/MariaDB 的唯一索引允许多行 NULL。
    bgmid: int(),
    title: varchar({ length: 255 }).notNull(),
    originalTitle: varchar("original_title", { length: 255 }),
    poster: text(),
    airDate: varchar("air_date", { length: 16 }),
    tags: json().$type<string[]>().notNull(),
    summary: text().notNull(),
    platform: varchar({ length: 32 }),
    adminNote: varchar("admin_note", { length: 500 }).notNull().default(""),
    hidden: boolean().notNull().default(false),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_season_vote_option_poll_bgmid").on(table.pollId, table.bgmid),
    index("idx_season_vote_option_poll_sort").on(table.pollId, table.sortOrder),
  ]
);
