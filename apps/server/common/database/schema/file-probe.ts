import {
  mysqlTable,
  int,
  varchar,
  bigint,
  text,
  json,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const fileProbe = mysqlTable(
  "file_probe",
  {
    id: int().notNull().autoincrement().primaryKey(),
    driveId: varchar("drive_id", { length: 100 }).notNull(),
    path: varchar({ length: 1024 }).notNull(),
    size: bigint({ mode: "number" }).notNull().default(0),
    /** 原始修改时间字符串，用于缓存失效比对（size + modified + engine_version） */
    modified: varchar({ length: 64 }).notNull().default(""),
    container: varchar({ length: 32 }),
    durationMs: int("duration_ms"),
    video: json(),
    audio: json(),
    subtitles: json(),
    /** ok | partial | unsupported | failed */
    status: varchar({ length: 16 }).notNull(),
    engine: varchar({ length: 64 }).notNull(),
    engineVersion: varchar("engine_version", { length: 32 }).notNull(),
    error: text(),
    probedAt: timestamp("probed_at", { mode: "date" }).notNull().defaultNow(),
  },
  (table) => ({
    drivePathUk: uniqueIndex("uk_file_probe_drive_path").on(table.driveId, table.path),
    statusIdx: index("idx_file_probe_status").on(table.status),
  }),
);
