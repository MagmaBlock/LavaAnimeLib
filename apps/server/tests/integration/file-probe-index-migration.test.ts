import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mysql from "mysql2";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const ROOT_PASS = "test_root_password";
const TS = Date.now();
const upgradeDb = `lavaanime_probe_idx_mig_${TS}`;
const tempDirs: string[] = [];
const migrationSource = path.resolve(import.meta.dirname, "../../drizzle");
const PREFIX_MIGRATION_TAG = "0021_file_probe_drive_path_prefix";
const TARGET_INDEXES = [
  "idx_file_index_drive_path",
  "idx_file_probe_drive_path",
];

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lavaanime-probe-idx-mig-"));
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

async function getMigrationCount(connection: mysql.Connection): Promise<number> {
  const rows = await query<{ count: number }>(
    connection,
    "SELECT COUNT(*) AS count FROM `__drizzle_migrations`",
  );
  return Number(rows[0]?.count ?? 0);
}

async function getIndexStats(connection: mysql.Connection, database: string) {
  return query<{
    tableName: string;
    indexName: string;
    indexType: string;
    nonUnique: number;
    seq: number;
    columnName: string;
    subPart: number | null;
  }>(
    connection,
    `SELECT TABLE_NAME AS tableName, INDEX_NAME AS indexName,
            INDEX_TYPE AS indexType, NON_UNIQUE AS nonUnique,
            SEQ_IN_INDEX AS seq, COLUMN_NAME AS columnName, SUB_PART AS subPart
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND INDEX_NAME IN (?, ?, ?, ?)
     ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
    [
      database,
      ...TARGET_INDEXES,
      "uk_drive_path",
      "uk_file_probe_drive_path",
    ],
  );
}

async function getShowCreateTable(
  connection: mysql.Connection,
  table: string,
): Promise<string> {
  const rows = await query<{ "Create Table": string }>(
    connection,
    `SHOW CREATE TABLE \`${table}\``,
  );
  return rows[0]?.["Create Table"] ?? "";
}

const journal = JSON.parse(
  fs.readFileSync(path.join(migrationSource, "meta", "_journal.json"), "utf-8"),
) as { entries: Array<{ idx: number; tag: string }> };
const TOTAL_MIGRATIONS = journal.entries.length;

afterAll(async () => {
  await dropDatabase(upgradeDb);
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("file_index / file_probe 编码探测前缀索引迁移", () => {
  it(
    "0020 旧结构的两张表唯一键退化为 HASH，升级 0021 后补上 BTREE(255) 索引且幂等",
    async () => {
      expect(journal.entries.some((entry) => entry.tag === PREFIX_MIGRATION_TAG)).toBe(
        true,
      );
      await createDatabase(upgradeDb);
      const conn = createRootConnection(upgradeDb);
      try {
        // 1. 先跑到 0020（旧结构），复现唯一键因 4496B > 3072B 被降级为 USING HASH。
        await runMigrations(conn, copyMigrations(20));
        expect(await getMigrationCount(conn)).toBe(21);

        const fileIndexBefore = await getShowCreateTable(conn, "file_index");
        const fileProbeBefore = await getShowCreateTable(conn, "file_probe");
        expect(fileIndexBefore).toContain(
          "UNIQUE KEY `uk_drive_path` (`drive_id`,`path`) USING HASH",
        );
        expect(fileProbeBefore).toContain(
          "UNIQUE KEY `uk_file_probe_drive_path` (`drive_id`,`path`) USING HASH",
        );

        const statsBefore = await getIndexStats(conn, upgradeDb);
        expect(
          statsBefore.filter((row) => TARGET_INDEXES.includes(row.indexName)),
        ).toEqual([]);

        // 2. 写入存量数据后再升级，确认迁移零数据改动、唯一约束完好。
        await conn
          .promise()
          .query(
            "INSERT INTO file_index (drive_id, path, name, size, type, deleted, modified, first_seen_at) VALUES ('D1', '/anime/ep01.mkv', 'ep01.mkv', 100, 'file', 0, NOW(), NOW())",
          );
        await conn
          .promise()
          .query(
            "INSERT INTO file_probe (drive_id, path, size, modified, status, engine, engine_version) VALUES ('D1', '/anime/ep01.mkv', 100, '', 'ok', 'mediabunny', '1.66.7')",
          );

        // 3. 执行 0020→0021 升级。
        await runMigrations(conn, copyMigrations());
        expect(await getMigrationCount(conn)).toBe(TOTAL_MIGRATIONS);
        expect(TOTAL_MIGRATIONS).toBeGreaterThanOrEqual(22);

        const fileIndexAfter = await getShowCreateTable(conn, "file_index");
        const fileProbeAfter = await getShowCreateTable(conn, "file_probe");
        // 原唯一键保持不动（仍为 HASH），新增的 BTREE 前缀索引与它并存。
        expect(fileIndexAfter).toContain(
          "UNIQUE KEY `uk_drive_path` (`drive_id`,`path`) USING HASH",
        );
        expect(fileProbeAfter).toContain(
          "UNIQUE KEY `uk_file_probe_drive_path` (`drive_id`,`path`) USING HASH",
        );
        expect(fileIndexAfter).toContain(
          "KEY `idx_file_index_drive_path` (`drive_id`,`path`(255))",
        );
        expect(fileProbeAfter).toContain(
          "KEY `idx_file_probe_drive_path` (`drive_id`,`path`(255))",
        );

        // 4. INFORMATION_SCHEMA 校验：新索引为 BTREE，path 列前缀长度为 255。
        const statsAfter = await getIndexStats(conn, upgradeDb);
        for (const indexName of TARGET_INDEXES) {
          const indexRows = statsAfter.filter((row) => row.indexName === indexName);
          expect(indexRows).toHaveLength(2);
          expect(indexRows[0]).toMatchObject({
            columnName: "drive_id",
            indexType: "BTREE",
            nonUnique: 1,
            seq: 1,
            subPart: null,
          });
          expect(indexRows[1]).toMatchObject({
            columnName: "path",
            indexType: "BTREE",
            nonUnique: 1,
            seq: 2,
            subPart: 255,
          });
        }

        // 5. 原有唯一键仍生效（重复写入同 drive_id + path 报 1062）。
        await expect(
          conn
            .promise()
            .query(
              "INSERT INTO file_index (drive_id, path, name, size, type, deleted) VALUES ('D1', '/anime/ep01.mkv', 'dup.mkv', 100, 'file', 0)",
            ),
        ).rejects.toMatchObject({ errno: 1062 });
        await expect(
          conn
            .promise()
            .query(
              "INSERT INTO file_probe (drive_id, path, size, modified, status, engine, engine_version) VALUES ('D1', '/anime/ep01.mkv', 100, '', 'ok', 'mediabunny', '1.66.7')",
            ),
        ).rejects.toMatchObject({ errno: 1062 });

        const fileIndexRows = await query<{ count: number }>(
          conn,
          "SELECT COUNT(*) AS count FROM file_index",
        );
        const fileProbeRows = await query<{ count: number }>(
          conn,
          "SELECT COUNT(*) AS count FROM file_probe",
        );
        expect(Number(fileIndexRows[0]?.count)).toBe(1);
        expect(Number(fileProbeRows[0]?.count)).toBe(1);

        // 6. 幂等重入：手工重复执行 0021 SQL 两遍不报错，索引不重复且定义不变。
        const migrationSql = fs.readFileSync(
          path.join(migrationSource, `${PREFIX_MIGRATION_TAG}.sql`),
          "utf-8",
        );
        const statements = migrationSql
          .split("--> statement-breakpoint")
          .map((statement) => statement.trim())
          .filter(Boolean);
        for (let round = 0; round < 2; round += 1) {
          for (const statement of statements) {
            await conn.promise().query(statement);
          }
        }
        const statsAfterRerun = await getIndexStats(conn, upgradeDb);
        expect(statsAfterRerun).toEqual(statsAfter);
        expect(await getMigrationCount(conn)).toBe(TOTAL_MIGRATIONS);
      } finally {
        await conn.promise().end();
      }
    },
    90_000,
  );
});
