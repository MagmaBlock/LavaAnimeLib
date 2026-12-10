import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { db, pool } from "../../common/database/connection.js";

/**
 * 一次性铺底：给存量文件写入 first_seen_at = modified。
 *
 * 默认只做检查（dry-run）；确认无误后加 --apply 才写库。
 * 如果发现某天有大量文件共用同一个修改时间（疑似批量迁移/改权限），
 * 默认拒绝执行；人工核对后可以加 --force 跳过。
 *
 * 只应在本地/测试库或经批准的维护窗口执行，不要连生产库直接跑。
 */

const SPIKE_THRESHOLD = 200;

interface SpikeRow {
  drive_id: string;
  day: string;
  c: number;
}

interface CountRow {
  c: number;
}

interface UpdateResult {
  affectedRows?: number;
}

async function findSpikes(): Promise<SpikeRow[]> {
  const [rows] = await db.execute(sql`
    SELECT drive_id, DATE(modified) AS day, COUNT(*) AS c
    FROM file_index
    WHERE deleted = 0
      AND type = 'file'
      AND modified IS NOT NULL
    GROUP BY drive_id, DATE(modified)
    HAVING c >= ${SPIKE_THRESHOLD}
    ORDER BY c DESC
    LIMIT 20
  `);
  return rows as unknown as SpikeRow[];
}

async function countCandidates(): Promise<number> {
  const [rows] = await db.execute(sql`
    SELECT COUNT(*) AS c
    FROM file_index
    WHERE first_seen_at IS NULL
      AND deleted = 0
      AND type = 'file'
      AND modified IS NOT NULL
      AND modified >= '2000-01-01'
      AND modified <= NOW()
  `);
  const list = rows as unknown as CountRow[];
  return Number(list[0]?.c ?? 0);
}

async function applyBackfill(): Promise<number> {
  const [result] = await db.execute(sql`
    UPDATE file_index
    SET first_seen_at = modified
    WHERE first_seen_at IS NULL
      AND deleted = 0
      AND type = 'file'
      AND modified IS NOT NULL
      AND modified >= '2000-01-01'
      AND modified <= NOW()
  `);
  const updateResult = result as unknown as UpdateResult;
  return Number(updateResult.affectedRows ?? 0);
}

export async function runSeedFirstSeen(
  apply: boolean,
  force: boolean
): Promise<number> {
  console.log("检查 modified 的按天分布（疑似批量改时间的尖峰）...");
  const spikes = await findSpikes();
  if (spikes.length === 0) {
    console.log("未发现单节点单日 >= 200 行的修改时间尖峰。");
  } else {
    console.table(spikes);
    if (!force) {
      console.error(
        "发现疑似批量修改时间的尖峰。请确认这些文件是否真的在对应日期入库；" +
          "如果确认无误，加 --force 再执行。"
      );
      return 1;
    }
  }

  const candidates = await countCandidates();
  console.log(`待铺底文件：${candidates} 行（first_seen_at 为空、未删除、类型 file）。`);

  if (!apply) {
    console.log("当前是 dry-run。确认后加 --apply 执行铺底。");
    return 0;
  }

  const affected = await applyBackfill();
  console.log(`铺底完成：更新 ${affected} 行。`);
  return 0;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  try {
    process.exitCode = await runSeedFirstSeen(args.has("--apply"), args.has("--force"));
  } catch (error) {
    console.error("铺底失败：", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

const entryPath = process.argv[1];
const isDirectRun = (() => {
  if (!entryPath) return false;
  try {
    return (
      realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entryPath)
    );
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  void main();
}
