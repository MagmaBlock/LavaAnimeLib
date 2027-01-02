import { sql } from "drizzle-orm";
import {
  mysqlTable,
  int,
  varchar,
  bigint,
  tinyint,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const fileIndex = mysqlTable(
  "file_index",
  {
    id: int().notNull().autoincrement().primaryKey(),
    driveId: varchar("drive_id", { length: 100 }).notNull(),
    animeId: int("anime_id"),
    path: varchar({ length: 1024 }).notNull(),
    name: varchar({ length: 512 }).notNull(),
    size: bigint({ mode: "number" }).notNull().default(0),
    type: varchar({ length: 4 }).notNull(),
    deleted: tinyint().notNull().default(0),
    modified: timestamp({ mode: "date" }),
    /** 该行第一次被写入索引的时间；后续扫盘/恢复/按需刷新都不改它 */
    firstSeenAt: timestamp("first_seen_at", { mode: "date" }),
    indexedAt: timestamp("indexed_at", { mode: "date" }).notNull().defaultNow(),
  },
  (table) => ({
    drivePathUk: uniqueIndex("uk_drive_path").on(table.driveId, table.path),
    /**
     * 唯一键 (drive_id, path) 在 utf8mb4 下占 100*4 + 1024*4 = 4496B，超过 InnoDB BTREE
     * 3072B 上限，MariaDB 建表时会自动把 uk_drive_path 降级为 USING HASH，而 HASH 索引不能
     * 用于 JOIN/点查。此索引用 255 字符 BTREE 前缀（100*4 + 255*4 = 1420B < 3072B）替代命中；
     * Drizzle 无独立前缀长度参数，这里以 SQL 表达式声明，迁移 0021 使用 IF NOT EXISTS 幂等创建。
     */
    drivePathPrefixIdx: index("idx_file_index_drive_path").on(
      table.driveId,
      sql`${table.path}(255)`,
    ),
    animeIdIdx: index("idx_anime_id").on(table.animeId),
    driveTypeIdx: index("idx_drive_type").on(table.driveId, table.type),
    deletedIndexedIdx: index("idx_deleted_indexed").on(table.deleted, table.indexedAt),
    deletedFirstSeenIdx: index("idx_deleted_first_seen").on(table.deleted, table.firstSeenAt),
  }),
);
