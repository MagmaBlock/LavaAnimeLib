import pLimit from "p-limit";
import type { LimitFunction } from "p-limit";
import { db } from "../../common/database/connection.js";
import { drives } from "../../common/database/schema/drive.js";
import { and, eq, inArray } from "drizzle-orm";
import { createDriver } from "../../common/filesystem/factory.js";
import type { FileSystemDriver, FileSystemEntry } from "../../common/filesystem/types.js";
import { isVideoFileName } from "../../common/media/video-file.js";
import * as fileIndexService from "../../services/v2/anime/file-index.js";
import type { ProbeChangedFile } from "../../services/v2/anime/file-probe-jobs.js";
import {
  sanitizeScanError,
  updateDriveScanHealth,
} from "../../services/v2/drive/scan-health.js";
import { log } from "../../common/tools/logger.js";
import type { DriveConfig } from "@lavaanime/shared";
import { parseJsonField } from "../../common/tools/parse-json-field.js";

const DIR_CONCURRENCY = 4;
const WRITE_CONCURRENCY = 2;

export interface ScanDriveResult {
  driveId: string;
  ok: boolean;
  /** 该节点是否参与番剧库识别/覆盖判定 */
  librarySync: boolean;
  rows: number;
  finishedAt: Date;
  /** 本次扫描新增或 size/modified 变化的有效视频，用于扫盘后自动探测 */
  changedVideoFiles?: ProbeChangedFile[];
  error?: string;
}

export interface ScanReport {
  /** 所有启用节点是否全部扫描成功（诊断用，包含非库节点） */
  ok: boolean;
  /** 至少一个库节点且全部库节点扫描成功时为 true */
  libraryOk: boolean;
  drives: ScanDriveResult[];
}

interface ScanStats {
  total: number;
  files: number;
  dirs: number;
  directories: number;
}

interface DirectoryScanResult {
  stats: ScanStats;
  failures: string[];
  changedEntries: fileIndexService.FileIndexUpsert[];
}

interface ScanContext {
  driveId: string;
  driver: FileSystemDriver;
  listLimit: LimitFunction;
  writeLimit: LimitFunction;
  /** 首次全量导入时不记录 first_seen_at，避免整库老文件刷屏 */
  recordFirstSeen: boolean;
}

export default async function scanAllDrives(): Promise<ScanReport> {
  return scanDrives();
}

/**
 * 扫描指定存储节点；不传 driveIds 时扫描全部 enabled 节点。
 * onDriveFinished 在每个节点结束（成功或失败）后立即回调，用于管理端展示进度。
 */
export async function scanDrives(
  driveIds?: string[],
  onDriveFinished?: (result: ScanDriveResult) => void,
): Promise<ScanReport> {
  if (driveIds && driveIds.length === 0) {
    return { ok: false, libraryOk: false, drives: [] };
  }

  const conditions = [eq(drives.enabled, 1)];
  if (driveIds) conditions.push(inArray(drives.id, driveIds));

  const driveRows = await db
    .select({
      id: drives.id,
      type: drives.type,
      config: drives.config,
      librarySync: drives.librarySync,
      lastScanAt: drives.lastScanAt,
    })
    .from(drives)
    .where(and(...conditions));

  log.info(`共 ${driveRows.length} 个存储节点待扫描`);

  const results = await Promise.all(
    driveRows.map(async (row) => {
      const result = await scanSingleDrive(row);
      onDriveFinished?.(result);
      return result;
    }),
  );
  const ok = results.length > 0 && results.every((result) => result.ok);
  const libraryDrives = results.filter((result) => result.librarySync);
  const libraryOk =
    libraryDrives.length > 0 && libraryDrives.every((result) => result.ok);

  return { ok, libraryOk, drives: results };
}

async function scanSingleDrive(row: {
  id: string;
  type: string;
  config: unknown;
  librarySync: number;
  lastScanAt: Date | null;
}): Promise<ScanDriveResult> {
  let ok = false;
  let rows = 0;
  let error: string | undefined;
  let config: unknown = null;
  let outcome: DirectoryScanResult | null = null;
  const librarySync = row.librarySync === 1;

  try {
    config = parseJsonField(row.config);
    if (!config) {
      throw new Error(`Drive ${row.id} 的 config 无效或未配置`);
    }
    if (typeof row.type !== "string" || row.type.length === 0) {
      throw new Error(`Drive ${row.id} 的 type 无效或未配置`);
    }

    const driver = createDriver({
      type: row.type,
      config: config as unknown as DriveConfig,
    });
    // 从没成功扫过、索引里也没有任何行 = 首次导入；这次不记录 first_seen_at。
    const isInitialImport =
      row.lastScanAt === null &&
      (await fileIndexService.countByDrive(row.id)) === 0;
    log.info(`[${row.id}] 开始全量扫描...`);

    outcome = await scanDirectory(
      {
        driveId: row.id,
        driver,
        listLimit: pLimit(DIR_CONCURRENCY),
        writeLimit: pLimit(WRITE_CONCURRENCY),
        recordFirstSeen: !isInitialImport,
      },
      "/",
    );

    rows = outcome.stats.total;

    if (outcome.failures.length === 0) {
      ok = true;
      log.info(
        `[${row.id}] 扫描完成: ${outcome.stats.total} 条 (${outcome.stats.files} 文件, ${outcome.stats.dirs} 目录, ${outcome.stats.directories} 个文件夹)`,
      );
    } else {
      error = sanitizeScanError(outcome.failures.join("; "), config);
      log.error(
        `[${row.id}] 扫描未完成: ${outcome.failures.length} 个目录/写入失败, 已观察 ${rows} 条`,
      );
    }
  } catch (err) {
    error = sanitizeScanError(err, config);
    log.error(err, `扫描 Drive ${row.id} 失败`);
  }

  const finishedAt = new Date();
  const changedVideoFiles: ProbeChangedFile[] = [
    ...new Map<string, ProbeChangedFile>(
      (outcome?.changedEntries ?? [])
        .filter((entry) => entry.type === "file" && isVideoFileName(entry.name))
        .map((entry): [string, ProbeChangedFile] => [
          `${entry.driveId}\u0000${entry.path}`,
          {
            driveId: entry.driveId,
            path: entry.path,
            name: entry.name,
            size: entry.size ?? 0,
            modified: entry.modified ?? null,
          },
        ]),
    ).values(),
  ];

  try {
    await updateDriveScanHealth(row.id, {
      ok,
      rows,
      error,
      scannedAt: finishedAt,
    });
  } catch (healthError) {
    log.error(healthError, `记录 Drive ${row.id} 扫描健康状态失败`);
  }

  return error
    ? { driveId: row.id, ok, librarySync, rows, finishedAt, changedVideoFiles, error }
    : { driveId: row.id, ok, librarySync, rows, finishedAt, changedVideoFiles };
}

async function scanDirectory(
  context: ScanContext,
  currentPath: string,
): Promise<DirectoryScanResult> {
  let entries: FileSystemEntry[];
  try {
    entries = await context.listLimit(() => context.driver.list(currentPath));
  } catch (err) {
    const error = sanitizeScanError(err);
    log.error(err, `列出目录失败: ${currentPath}`);
    return {
      stats: { total: 0, files: 0, dirs: 0, directories: 0 },
      failures: [`${currentPath}: ${error}`],
      changedEntries: [],
    };
  }

  const fileEntries = entries.filter((entry) => entry.type === "file");
  const dirEntries = entries.filter((entry) => entry.type === "dir");
  log.info(
    `[${context.driveId}] ${currentPath} → ${fileEntries.length} 文件, ${dirEntries.length} 目录`,
  );

  const currentPaths = entries.map((entry) => entry.path);
  const upsertEntries = entries.map((entry) => ({
    driveId: context.driveId,
    path: entry.path,
    name: entry.name,
    size: entry.size,
    type: entry.type,
    modified: entry.modified ? new Date(entry.modified) : null,
  }));

  const stats: ScanStats = {
    total: entries.length,
    files: fileEntries.length,
    dirs: dirEntries.length,
    directories: 1,
  };
  const failures: string[] = [];
  let changedEntries: fileIndexService.FileIndexUpsert[] = [];

  try {
    await context.writeLimit(async () => {
      changedEntries = await fileIndexService.upsertEntries(upsertEntries, {
        recordFirstSeen: context.recordFirstSeen,
      });
      await fileIndexService.softDeleteStale(
        context.driveId,
        currentPath,
        currentPaths,
      );
    });
  } catch (err) {
    const error = sanitizeScanError(err);
    log.error(err, `写入目录索引失败: ${currentPath}`);
    // 写入失败时不再向下递归，避免继续放大不完整的索引状态
    return { stats, failures: [`${currentPath}: ${error}`], changedEntries: [] };
  }

  if (dirEntries.length > 0) {
    const subResults = await Promise.all(
      dirEntries.map((entry) => scanDirectory(context, entry.path)),
    );
    for (const sub of subResults) {
      stats.total += sub.stats.total;
      stats.files += sub.stats.files;
      stats.dirs += sub.stats.dirs;
      stats.directories += sub.stats.directories;
      failures.push(...sub.failures);
      changedEntries.push(...sub.changedEntries);
    }
  }

  return { stats, failures, changedEntries };
}
