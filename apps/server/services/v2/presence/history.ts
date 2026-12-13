import { desc, gte, lt } from "drizzle-orm";
import type {
  PresenceHistoryData,
  PresencePeak,
  PresencePoint,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { presenceSnapshot } from "../../../common/database/schema/presence-snapshot.js";
import { log } from "../../../common/tools/logger.js";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";
import { aggregatePresenceSessions } from "./aggregate.js";
import { listPresenceSessions } from "./store.js";

/** 每 5 分钟采样一次：每天 288 条，足够画 24h 曲线 */
export const PRESENCE_SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000;
/** 快照保留 30 天，之后由定时任务清理 */
export const PRESENCE_SNAPSHOT_RETENTION_DAYS = 30;
/** 历史最高峰值写在 settings 表，不随快照清理丢失 */
export const PRESENCE_ALL_TIME_PEAK_KEY = "presence_all_time_peak";

const HISTORY_MAX_POINTS = 2200; // 168h × 12 点/小时 + 实时点，留一点余量
const LIVE_POINT_MERGE_WINDOW_MS = 60 * 1000;

type SnapshotRow = typeof presenceSnapshot.$inferSelect;

function rowToPoint(row: SnapshotRow): PresencePoint {
  return {
    recordedAt: new Date(row.recorded_at).toISOString(),
    total: row.total_online,
    users: row.logged_in_users,
    guests: row.guests,
    playing: row.playing_users,
    animes: row.active_animes,
  };
}

function pointToPeak(point: PresencePoint): PresencePeak {
  return {
    total: point.total,
    users: point.users,
    guests: point.guests,
    playing: point.playing,
    recordedAt: point.recordedAt,
  };
}

function maxPoint(points: PresencePoint[]): PresencePeak | null {
  let best: PresencePoint | null = null;
  for (const point of points) {
    if (!best || point.total > best.total) best = point;
  }
  return best ? pointToPeak(best) : null;
}

function parsePeak(raw: unknown): PresencePeak | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const total = Number(value.total);
  if (!Number.isFinite(total)) return null;
  const recordedAt =
    typeof value.recordedAt === "string" && !Number.isNaN(Date.parse(value.recordedAt))
      ? value.recordedAt
      : new Date(0).toISOString();
  return {
    total,
    users: Number(value.users) || 0,
    guests: Number(value.guests) || 0,
    playing: Number(value.playing) || 0,
    recordedAt,
  };
}

/** 当前内存态的实时聚合点（不落库）。 */
export function currentPresencePoint(now = Date.now()): PresencePoint {
  const aggregate = aggregatePresenceSessions(listPresenceSessions(now));
  return {
    recordedAt: new Date(now).toISOString(),
    total: aggregate.total,
    users: aggregate.users.length,
    guests: aggregate.guests,
    playing: aggregate.playingUsers,
    animes: aggregate.activeAnimeIds.length,
  };
}

async function readAllTimePeak(): Promise<PresencePeak | null> {
  try {
    return parsePeak(await getSiteSetting(PRESENCE_ALL_TIME_PEAK_KEY));
  } catch (error) {
    log.error(error, "读取历史在线峰值失败");
    return null;
  }
}

async function writeAllTimePeak(point: PresencePoint): Promise<void> {
  await setSiteSetting(PRESENCE_ALL_TIME_PEAK_KEY, pointToPeak(point));
}

/** 超过历史峰值才更新，返回是否刷新了记录。 */
export async function updateAllTimePeak(point: PresencePoint): Promise<boolean> {
  const existing = await readAllTimePeak();
  if (existing && existing.total >= point.total) return false;
  await writeAllTimePeak(point);
  return true;
}

/** 写入一条快照并顺带更新历史峰值。 */
export async function recordPresenceSnapshot(
  now: Date = new Date()
): Promise<{ point: PresencePoint; peakUpdated: boolean }> {
  const point = currentPresencePoint(now.getTime());
  await db.insert(presenceSnapshot).values({
    recorded_at: now,
    total_online: point.total,
    logged_in_users: point.users,
    guests: point.guests,
    playing_users: point.playing,
    active_animes: point.animes,
  });
  const peakUpdated = await updateAllTimePeak(point);
  return { point, peakUpdated };
}

/** 删除超过保留期的旧快照，返回删除行数。 */
export async function cleanupOldSnapshots(now: Date = new Date()): Promise<number> {
  const before = new Date(
    now.getTime() - PRESENCE_SNAPSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );
  const [result] = await db
    .delete(presenceSnapshot)
    .where(lt(presenceSnapshot.recorded_at, before));
  return Number(result.affectedRows ?? 0);
}

async function maxSnapshotPeak(): Promise<PresencePeak | null> {
  const [row] = await db
    .select()
    .from(presenceSnapshot)
    .orderBy(desc(presenceSnapshot.total_online))
    .limit(1);
  return row ? pointToPeak(rowToPoint(row)) : null;
}

/**
 * 近 N 小时曲线。末尾合并当前实时点：
 * 刚上线或距上次采样不足 5 分钟时，也能立即看到当前数据。
 */
export async function getPresenceHistory(
  hours = 24,
  now: Date = new Date()
): Promise<PresenceHistoryData> {
  const since = new Date(now.getTime() - hours * 60 * 60 * 1000);
  const rows = await db
    .select()
    .from(presenceSnapshot)
    .where(gte(presenceSnapshot.recorded_at, since))
    .orderBy(desc(presenceSnapshot.recorded_at))
    .limit(HISTORY_MAX_POINTS);

  // 先取最新的一段再翻转，避免 hours=168 时把最近的点截掉
  const points = rows.reverse().map(rowToPoint);
  const live = currentPresencePoint(now.getTime());
  const last = points[points.length - 1];

  if (
    last &&
    now.getTime() - new Date(last.recordedAt).getTime() < LIVE_POINT_MERGE_WINDOW_MS
  ) {
    points[points.length - 1] = { ...live, recordedAt: now.toISOString() };
  } else {
    points.push({ ...live, recordedAt: now.toISOString() });
  }

  const allTimePeak = (await readAllTimePeak()) ?? (await maxSnapshotPeak());

  return {
    points,
    peak24h: maxPoint(points),
    allTimePeak,
  };
}

/** 概览卡用的轻量峰值：只查一条 24h 最大 + settings 里的历史峰值。 */
export async function getPresencePeaks(
  now: Date = new Date()
): Promise<{ peak24h: PresencePeak | null; allTimePeak: PresencePeak | null }> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select()
    .from(presenceSnapshot)
    .where(gte(presenceSnapshot.recorded_at, since))
    .orderBy(desc(presenceSnapshot.total_online))
    .limit(1);

  const live = currentPresencePoint(now.getTime());
  let peak24h = row ? pointToPeak(rowToPoint(row)) : null;
  if (!peak24h || live.total > peak24h.total) peak24h = pointToPeak(live);

  const allTimePeak = (await readAllTimePeak()) ?? (await maxSnapshotPeak());

  return { peak24h, allTimePeak };
}

let schedulerStarted = false;
let sampleRunning = false;
let schedulerTimer: NodeJS.Timeout | null = null;

/**
 * 每 5 分钟采样 + 清理过期快照。测试环境不启动，定时器 unref，重复调用幂等。
 */
export function startPresenceSnapshotScheduler(): NodeJS.Timeout | null {
  if (schedulerStarted) return schedulerTimer;
  schedulerStarted = true;

  if (process.env.NODE_ENV === "test" || process.env.VITEST) return null;

  const sample = () => {
    if (sampleRunning) return;
    sampleRunning = true;
    void recordPresenceSnapshot()
      .then(({ point, peakUpdated }) => {
        if (peakUpdated) {
          log.info({ total: point.total }, "在线人数刷新历史峰值");
        }
      })
      .catch((error) => log.error(error, "记录在线快照失败"))
      .finally(() => {
        sampleRunning = false;
      });

    void cleanupOldSnapshots().catch((error) =>
      log.error(error, "清理过期在线快照失败")
    );
  };

  const first = setTimeout(sample, 60_000);
  first.unref();
  schedulerTimer = setInterval(sample, PRESENCE_SNAPSHOT_INTERVAL_MS);
  schedulerTimer.unref();
  return schedulerTimer;
}
