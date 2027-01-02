import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mysql from "mysql2";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const ROOT_PASS = "test_root_password";
const TS = Date.now();
const freshDb = `lavaanime_vote_mig_fresh_${TS}`;
const upgradeDb = `lavaanime_vote_mig_upgrade_${TS}`;
const tempDirs: string[] = [];
const migrationSource = path.resolve(import.meta.dirname, "../../drizzle");

function createRootConnection(database?: string) {
  return mysql.createConnection({
    host: "127.0.0.1",
    port: 3307,
    user: "root",
    password: ROOT_PASS,
    database,
  });
}

async function createDatabase(name: string): Promise<void> {
  const conn = createRootConnection();
  try {
    await conn
      .promise()
      .query(
        `CREATE DATABASE \`${name}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_as_ci`,
      );
  } finally {
    await conn.promise().end();
  }
}

async function dropDatabase(name: string): Promise<void> {
  const conn = createRootConnection();
  try {
    await conn.promise().query(`DROP DATABASE IF EXISTS \`${name}\``);
  } finally {
    await conn.promise().end();
  }
}

function copyMigrations(maxJournalIdx?: number): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lavaanime-vote-mig-"));
  tempDirs.push(dir);
  fs.cpSync(migrationSource, dir, { recursive: true });
  if (maxJournalIdx !== undefined) {
    const journalPath = path.join(dir, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf-8")) as {
      entries: Array<{ idx: number }>;
    };
    journal.entries = journal.entries.filter((entry) => entry.idx <= maxJournalIdx);
    fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  }
  return dir;
}

async function runMigrations(
  connection: mysql.Connection,
  folder: string,
): Promise<void> {
  const db = drizzle({ client: connection });
  await migrate(db, { migrationsFolder: folder });
}

async function query<T = Record<string, unknown>>(
  connection: mysql.Connection,
  sqlText: string,
  params: unknown[] = [],
): Promise<T[]> {
  const [rows] = await connection.promise().query(sqlText, params);
  return rows as T[];
}

async function getVoteMigrationState(connection: mysql.Connection, database: string) {
  const tables = await query<{ name: string }>(
    connection,
    `SELECT TABLE_NAME AS name FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME LIKE 'season_vote_%'
     ORDER BY TABLE_NAME`,
    [database],
  );
  const migrations = await query<{ count: number }>(
    connection,
    "SELECT COUNT(*) AS count FROM `__drizzle_migrations`",
  );
  return {
    tables: tables.map((row) => row.name),
    migrationCount: Number(migrations[0]?.count ?? 0),
  };
}

async function getUniqueIndexes(connection: mysql.Connection, database: string) {
  const rows = await query<{
    indexName: string;
    tableName: string;
    columnName: string;
    seq: number;
  }>(
    connection,
    `SELECT INDEX_NAME AS indexName, TABLE_NAME AS tableName,
            COLUMN_NAME AS columnName, SEQ_IN_INDEX AS seq
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND NON_UNIQUE = 0
       AND INDEX_NAME LIKE 'uq_season_vote_%'
     ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
    [database],
  );
  const map = new Map<string, string>();
  for (const row of rows) {
    const key = `${row.tableName}:${row.indexName}`;
    map.set(key, `${map.get(key) ?? ""}${map.has(key) ? "," : ""}${row.columnName}`);
  }
  return map;
}

const EXPECTED_TABLES = [
  "season_vote_ballot",
  "season_vote_choice",
  "season_vote_option",
  "season_vote_poll",
];

const EXPECTED_UNIQUE_INDEXES: Record<string, string> = {
  "season_vote_ballot:uq_season_vote_ballot_poll_user": "poll_id,user_id",
  "season_vote_choice:uq_season_vote_choice_poll_user_option":
    "poll_id,user_id,option_id",
  "season_vote_option:uq_season_vote_option_poll_bgmid": "poll_id,bgmid",
};

const journal = JSON.parse(
  fs.readFileSync(path.join(migrationSource, "meta", "_journal.json"), "utf-8"),
) as { entries: Array<{ idx: number }> };
const TOTAL_MIGRATIONS = journal.entries.length;

afterAll(async () => {
  await Promise.allSettled([dropDatabase(freshDb), dropDatabase(upgradeDb)]);
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("投票系统数据库迁移", () => {
  it(
    "空库 0000→最新 全量迁移创建 4 张表与唯一索引",
    async () => {
      await createDatabase(freshDb);
      const conn = createRootConnection(freshDb);
      try {
        await runMigrations(conn, copyMigrations());
        const state = await getVoteMigrationState(conn, freshDb);
        expect(state.migrationCount).toBe(TOTAL_MIGRATIONS);
        expect(TOTAL_MIGRATIONS).toBeGreaterThanOrEqual(20);
        expect(state.tables).toEqual(EXPECTED_TABLES);

        const indexes = await getUniqueIndexes(conn, freshDb);
        expect(Object.fromEntries(indexes)).toEqual(EXPECTED_UNIQUE_INDEXES);

        const columns = await query<{
          columnName: string;
          columnDefault: string | null;
          isNullable: string;
        }>(
          conn,
          `SELECT COLUMN_NAME AS columnName, COLUMN_DEFAULT AS columnDefault,
                  IS_NULLABLE AS isNullable
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'season_vote_poll'
           ORDER BY ORDINAL_POSITION`,
          [freshDb],
        );
        const columnMap = new Map(columns.map((c) => [c.columnName, c]));
        expect(columnMap.get("planned_count")).toMatchObject({
          columnDefault: "30",
          isNullable: "YES",
        });
        expect(columnMap.get("max_votes")).toMatchObject({
          columnDefault: "10",
          isNullable: "NO",
        });
        expect(columnMap.get("status")).toMatchObject({
          columnDefault: "'draft'",
          isNullable: "NO",
        });
        expect(columnMap.has("guide_links")).toBe(true);
        expect(columnMap.has("show_on_home")).toBe(true);
        expect(columnMap.has("show_on_index")).toBe(true);
        expect(columnMap.get("show_live_votes")).toMatchObject({
          columnDefault: "1",
          isNullable: "NO",
        });
      } finally {
        await conn.promise().end();
      }
    },
    60_000,
  );

  it(
    "已有 0019 库升级到最新 后新增管理员备注并允许 bgmid 为空",
    async () => {
      await createDatabase(upgradeDb);
      const conn = createRootConnection(upgradeDb);
      try {
        await runMigrations(conn, copyMigrations(19));
        const before = await getVoteMigrationState(conn, upgradeDb);
        // 截断到 idx <= 19 即 0000..0019 共 20 条迁移。
        expect(before.migrationCount).toBe(20);
        expect(before.tables).toEqual(EXPECTED_TABLES);

        await conn
          .promise()
          .query(
            "INSERT INTO season_vote_poll (title, season_year, season_month, description, guide_links, start_time, end_time, created_by) VALUES ('0019 存量投票', 2027, 1, '', '[]', NOW(), DATE_ADD(NOW(), INTERVAL 1 DAY), 1)",
          );
        await conn
          .promise()
          .query(
            "INSERT INTO season_vote_option (poll_id, bgmid, title, tags, summary, hidden, sort_order) VALUES (1, 888001, '0019 存量候选', '[]', '', 1, 1)",
          );

        await runMigrations(conn, copyMigrations());
        const after = await getVoteMigrationState(conn, upgradeDb);
        expect(after.migrationCount).toBe(TOTAL_MIGRATIONS);
        expect(after.tables).toEqual(EXPECTED_TABLES);

        const indexes = await getUniqueIndexes(conn, upgradeDb);
        expect(Object.fromEntries(indexes)).toEqual(EXPECTED_UNIQUE_INDEXES);

        const optionColumns = await query<{
          columnName: string;
          columnDefault: string | null;
          isNullable: string;
        }>(
          conn,
          `SELECT COLUMN_NAME AS columnName, COLUMN_DEFAULT AS columnDefault,
                  IS_NULLABLE AS isNullable
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'season_vote_option'
             AND COLUMN_NAME IN ('bgmid', 'admin_note')
           ORDER BY COLUMN_NAME`,
          [upgradeDb],
        );
        const optionColumnMap = new Map(
          optionColumns.map((column) => [column.columnName, column]),
        );
        expect(optionColumnMap.get("bgmid")).toMatchObject({
          isNullable: "YES",
        });
        expect(optionColumnMap.get("admin_note")).toMatchObject({
          columnDefault: "''",
          isNullable: "NO",
        });

        const existingOptions = await query<{
          bgmid: number | null;
          title: string;
          hidden: number;
          adminNote: string;
        }>(
          conn,
          "SELECT bgmid, title, hidden, admin_note AS adminNote FROM season_vote_option ORDER BY id",
        );
        expect(existingOptions).toEqual([
          { bgmid: 888001, title: "0019 存量候选", hidden: 1, adminNote: "" },
        ]);

        // 0020 允许同一期次插入多条 bgmid = NULL 的自定义作品。
        await conn
          .promise()
          .query(
            "INSERT INTO season_vote_option (poll_id, bgmid, title, tags, summary) VALUES (1, NULL, '自定义甲', '[]', ''), (1, NULL, '自定义乙', '[]', '')",
          );
        const customRows = await query<{ title: string; bgmid: number | null }>(
          conn,
          "SELECT title, bgmid FROM season_vote_option WHERE bgmid IS NULL ORDER BY id",
        );
        expect(customRows.map((row) => row.title)).toEqual(["自定义甲", "自定义乙"]);
        expect(customRows.every((row) => row.bgmid === null)).toBe(true);

        await conn
          .promise()
          .query(
            "INSERT INTO season_vote_poll (title, season_year, season_month, description, guide_links, start_time, end_time, created_by) VALUES ('升级后写入', 2027, 1, '', '[]', NOW(), DATE_ADD(NOW(), INTERVAL 1 DAY), 1)",
          );
        const rows = await query<{ title: string; showLiveVotes: number }>(
          conn,
          "SELECT title, show_live_votes AS showLiveVotes FROM season_vote_poll",
        );
        expect(rows.map((r) => r.title)).toEqual([
          "0019 存量投票",
          "升级后写入",
        ]);
        expect(rows[1]?.showLiveVotes).toBe(1);

        await conn
          .promise()
          .query(
            "INSERT INTO season_vote_ballot (poll_id, user_id, remark) VALUES (1, 7, '第一次')",
          );
        await expect(
          conn
            .promise()
            .query(
              "INSERT INTO season_vote_ballot (poll_id, user_id, remark) VALUES (1, 7, '重复')",
            ),
        ).rejects.toMatchObject({ errno: 1062 });
        const ballots = await query<{ remark: string }>(
          conn,
          "SELECT remark FROM season_vote_ballot",
        );
        expect(ballots.map((b) => b.remark)).toEqual(["第一次"]);
      } finally {
        await conn.promise().end();
      }
    },
    60_000,
  );
});
