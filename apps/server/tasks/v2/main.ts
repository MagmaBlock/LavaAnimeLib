import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pool } from "../../common/database/connection.js";
import { log } from "../../common/tools/logger.js";
import type { FileProbeBatchRefreshResult } from "@lavaanime/shared";
import scanAllDrives from "./scan.js";
import type { ScanReport } from "./scan.js";
import { applyLibrarySync } from "../../services/v2/anime/library-sync.js";
import type { LibrarySyncApplyResult } from "../../services/v2/anime/library-sync.js";
import {
  probeChangedVideosAfterScan,
  type ProbeChangedFile,
} from "../../services/v2/anime/file-probe-jobs.js";

export interface MainTaskDeps {
  scan: () => Promise<ScanReport>;
  applySync: () => Promise<LibrarySyncApplyResult>;
  probeChanged?: (files: ProbeChangedFile[]) => Promise<FileProbeBatchRefreshResult>;
}

export async function doAll(
  deps: MainTaskDeps = {
    scan: scanAllDrives,
    applySync: applyLibrarySync,
    probeChanged: probeChangedVideosAfterScan,
  },
): Promise<number> {
  log.info("开始全量扫描文件系统索引...");

  let report: ScanReport;
  try {
    report = await deps.scan();
  } catch (error) {
    log.error(error, "全量扫描异常终止");
    return 1;
  }

  const changedVideoFiles = report.drives.flatMap(
    (drive) => drive.changedVideoFiles ?? [],
  );
  if (changedVideoFiles.length > 0) {
    try {
      const result = await (deps.probeChanged ?? probeChangedVideosAfterScan)(
        changedVideoFiles,
      );
      if (result.processed > 0) {
        log.info(
          `扫盘后自动探测完成: ${result.processed} 个视频，成功 ${result.succeeded}，失败 ${result.failed}`,
        );
      }
    } catch (error) {
      // 探测失败只记日志，绝不影响本次扫描/番剧识别结果
      log.error(error, "扫盘后自动探测失败（不影响扫描结果）");
    }
  }

  const failed = report.drives.filter((drive) => !drive.ok);
  const libraryDrives = report.drives.filter((drive) => drive.librarySync);

  if (!report.libraryOk) {
    if (libraryDrives.length === 0) {
      log.error(
        "没有参与番剧识别的存储节点 (需同时启用节点与库范围), 已跳过番剧识别",
      );
    } else {
      const failedLibrary = libraryDrives.filter((drive) => !drive.ok);
      const detail = failedLibrary
        .map((drive) => `${drive.driveId}: ${drive.error ?? "未知错误"}`)
        .join("; ");
      log.error(
        `番剧库扫描未完全成功 (${failedLibrary.length}/${libraryDrives.length} 个库节点失败): ${detail}`,
      );
    }
    log.error("已跳过番剧识别, 请修复扫描错误后重新执行");
    return 1;
  }

  if (failed.length > 0) {
    const detail = failed
      .map((drive) => `${drive.driveId}: ${drive.error ?? "未知错误"}`)
      .join("; ");
    log.warn(
      `非库存储节点扫描失败 (${failed.length} 个): ${detail}; 不影响番剧识别, 继续执行`,
    );
    const libraryRows = libraryDrives.reduce((sum, drive) => sum + drive.rows, 0);
    log.info(
      `番剧库扫描已完成: ${libraryDrives.length} 个库节点, ${libraryRows} 条索引; ${failed.length} 个非库节点失败`,
    );
  } else {
    const totalRows = report.drives.reduce((sum, drive) => sum + drive.rows, 0);
    log.info(
      `所有扫描任务已经完成: ${report.drives.length} 个存储节点, ${totalRows} 条索引`,
    );
  }

  log.info("开始识别新入盘番剧...");
  try {
    const result = await deps.applySync();
    log.info(
      `番剧识别完成: 新增 ${result.inserted}, 恢复 ${result.restored}, 标记缺失 ${result.markedMissing}, 改名 ${result.renamed}`,
    );
    if (result.preview.missing.length > 0) {
      if (result.missingSkippedReason) {
        log.info(
          `发现 ${result.preview.missing.length} 部库内番剧在文件索引中未见，${result.missingSkippedReason}，未标记删除。`,
        );
      } else if (result.markedMissing < result.preview.missing.length) {
        log.warn(
          `发现 ${result.preview.missing.length} 部库内番剧在文件索引中未见，实际标记 ${result.markedMissing} 部（其余可能已被更新）。`,
        );
      }
    }
    if (result.preview.unmatched.length > 0) {
      log.warn(
        `发现 ${result.preview.unmatched.length} 个无法自动识别的目录: ${result.preview.unmatched
          .map((item) => item.path)
          .join(", ")}`,
      );
    }
  } catch (error) {
    log.error(error, "番剧识别失败");
    return 1;
  }

  return 0;
}

async function runMain(): Promise<void> {
  let exitCode = 1;
  try {
    exitCode = await doAll();
  } catch (error) {
    log.error(error, "同步任务异常终止");
  } finally {
    process.exitCode = exitCode;
    log.info(
      exitCode === 0
        ? "同步任务完成, 将在 10 秒后关闭..."
        : "同步任务失败, 将在 10 秒后关闭...",
    );
    setTimeout(() => {
      void pool.end();
    }, 10000);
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
  void runMain();
}
