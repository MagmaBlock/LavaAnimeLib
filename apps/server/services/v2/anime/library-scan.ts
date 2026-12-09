import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { drives } from "../../../common/database/schema/drive.js";
import { log } from "../../../common/tools/logger.js";
import { scanDrives } from "../../../tasks/v2/scan.js";
import type { ScanDriveResult } from "../../../tasks/v2/scan.js";
import {
  LibrarySyncRejectedError,
  previewLibrarySync,
} from "./library-sync.js";
import type { LibrarySyncPreview } from "./library-sync.js";

/** 手动扫描结果保留 1 小时，超时要求管理员重新扫描。 */
const JOB_TTL_MS = 60 * 60 * 1000;

export type LibraryScanPhase = "scanning" | "previewing" | "done" | "failed";

export interface LibraryScanStatus {
  jobId: string | null;
  running: boolean;
  phase: "idle" | LibraryScanPhase;
  startedAt: number | null;
  finishedAt: number | null;
  /** 本次扫描选中的存储节点 */
  driveIds: string[];
  /** 已完成扫描的节点（成功或失败） */
  drives: ScanDriveResult[];
  preview: LibrarySyncPreview | null;
  error: string | null;
  /** 结果超过保留时间，需重新扫描 */
  expired: boolean;
}

export class LibraryScanRejectedError extends Error {}

export interface LibraryScanJob extends LibraryScanStatus {
  jobId: string;
}

let currentJob: LibraryScanJob | null = null;

function idleStatus(): LibraryScanStatus {
  return {
    jobId: null,
    running: false,
    phase: "idle",
    startedAt: null,
    finishedAt: null,
    driveIds: [],
    drives: [],
    preview: null,
    error: null,
    expired: false,
  };
}

export async function startLibraryScan(
  driveIds?: string[],
): Promise<{ job: LibraryScanJob } | { busy: true }> {
  if (currentJob?.running) return { busy: true };

  const libraryRows = await db
    .select({ id: drives.id })
    .from(drives)
    .where(and(eq(drives.enabled, 1), eq(drives.librarySync, 1)))
    .orderBy(asc(drives.sortOrder), asc(drives.id));
  const available = libraryRows.map((row) => row.id);
  if (available.length === 0) {
    throw new LibraryScanRejectedError(
      "没有启用且参与番剧库同步的存储节点",
    );
  }

  const requested =
    driveIds && driveIds.length > 0 ? [...new Set(driveIds)] : available;
  const invalid = requested.filter((id) => !available.includes(id));
  if (invalid.length > 0) {
    throw new LibraryScanRejectedError(
      `以下存储节点未启用或未参与番剧库同步: ${invalid.join(", ")}`,
    );
  }

  const job: LibraryScanJob = {
    jobId: randomUUID(),
    running: true,
    phase: "scanning",
    startedAt: Date.now(),
    finishedAt: null,
    driveIds: requested,
    drives: [],
    preview: null,
    error: null,
    expired: false,
  };
  currentJob = job;
  return { job };
}

/** 后台执行扫描：先扫描节点，再生成识别结果快照。 */
export async function executeLibraryScan(job: LibraryScanJob): Promise<void> {
  try {
    job.phase = "scanning";
    await scanDrives(job.driveIds, (result) => {
      job.drives.push(result);
    });

    job.phase = "previewing";
    job.preview = await previewLibrarySync({ driveIds: job.driveIds });
    job.phase = "done";
  } catch (error) {
    job.phase = "failed";
    job.error = error instanceof Error ? error.message : String(error);
    log.error(error, "手动番剧扫描失败");
  } finally {
    job.running = false;
    job.finishedAt = Date.now();
  }
}

export function getLibraryScanStatus(): LibraryScanStatus {
  const job = currentJob;
  if (!job) return idleStatus();

  return {
    jobId: job.jobId,
    running: job.running,
    phase: job.phase,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    driveIds: [...job.driveIds],
    drives: [...job.drives],
    preview: job.preview,
    error: job.error,
    expired:
      !job.running &&
      job.finishedAt !== null &&
      Date.now() - job.finishedAt > JOB_TTL_MS,
  };
}

/**
 * 取出某次手动扫描的结果快照，供执行时逐项核对勾选条目。
 * jobId 必须与最近一次扫描一致，避免执行过期结果。
 */
export async function requireLibraryScanPreview(
  jobId: string,
): Promise<LibrarySyncPreview> {
  const job = currentJob;
  if (!job || job.jobId !== jobId) {
    throw new LibrarySyncRejectedError(
      "扫描结果不存在或已被新的扫描替换，请重新扫描",
    );
  }
  if (job.running) {
    throw new LibrarySyncRejectedError("扫描仍在进行，请等待完成");
  }
  if (job.phase !== "done" || !job.preview) {
    throw new LibrarySyncRejectedError(job.error ?? "扫描未完成，请重新扫描");
  }
  if (
    !job.running &&
    job.finishedAt !== null &&
    Date.now() - job.finishedAt > JOB_TTL_MS
  ) {
    throw new LibrarySyncRejectedError("扫描结果已超过 1 小时，请重新扫描");
  }
  return job.preview;
}
