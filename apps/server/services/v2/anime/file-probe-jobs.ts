import pLimit from "p-limit";
import { and, desc, eq, or, sql } from "drizzle-orm";
import type { FileProbeBatchRefreshResult, FileProbeStatus } from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { fileProbe } from "../../../common/database/schema/file-probe.js";
import { VIDEO_EXTENSIONS, isVideoFileName } from "../../../common/media/video-file.js";
import { log } from "../../../common/tools/logger.js";
import { getFileProbeMeta, isProbeCurrent } from "./file-probe.js";
import { getFileProbeSettings } from "./file-probe-settings.js";

export const AUTO_PROBE_LIMIT = 100;
const AUTO_PROBE_CONCURRENCY = 2;
const DRIP_CONCURRENCY = 2;

export interface ProbeChangedFile {
  driveId: string;
  path: string;
  name: string;
  size: number;
  modified: Date | null;
}

interface DripCandidate {
  driveId: string;
  path: string;
  name: string;
  size: number;
  modified: Date | null;
}

export function videoFileCondition() {
  return and(
    eq(fileIndex.type, "file"),
    eq(fileIndex.deleted, 0),
    or(
      ...VIDEO_EXTENSIONS.map(
        (extension) => sql`LOWER(${fileIndex.name}) LIKE ${`%.${extension}`}`,
      ),
    ),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function probeChangedVideosAfterScan(
  files: ProbeChangedFile[],
): Promise<FileProbeBatchRefreshResult> {
  const unique = new Map<string, ProbeChangedFile>();
  for (const file of files) {
    if (!isVideoFileName(file.name)) continue;
    unique.set(`${file.driveId}\u0000${file.path}`, file);
  }

  const targets = [...unique.values()]
    .sort((a, b) => (b.modified?.getTime() ?? 0) - (a.modified?.getTime() ?? 0))
    .slice(0, AUTO_PROBE_LIMIT);

  if (targets.length === 0) {
    return { requested: 0, processed: 0, succeeded: 0, failed: 0 };
  }

  const settings = await getFileProbeSettings();
  if (!settings.autoProbeOnSync) {
    return { requested: targets.length, processed: 0, succeeded: 0, failed: 0 };
  }

  const limit = pLimit(AUTO_PROBE_CONCURRENCY);
  let succeeded = 0;
  let failed = 0;

  await Promise.all(
    targets.map((file) =>
      limit(async () => {
        await sleep(80);
        try {
          const meta = await getFileProbeMeta(file.driveId, file.path);
          if (meta.status === "failed") {
            failed += 1;
          } else {
            succeeded += 1;
          }
        } catch (error) {
          failed += 1;
          log.warn(
            `[自动探测] ${file.driveId}:${file.path} 失败: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }),
    ),
  );

  log.info(
    `[自动探测] 本次扫盘新增/变化视频 ${targets.length} 个，成功 ${succeeded}，失败 ${failed}`,
  );
  return {
    requested: targets.length,
    processed: targets.length,
    succeeded,
    failed,
  };
}

export async function selectDripCandidates(limit: number): Promise<DripCandidate[]> {
  const rows = await db
    .select({
      driveId: fileIndex.driveId,
      path: fileIndex.path,
      name: fileIndex.name,
      size: fileIndex.size,
      modified: fileIndex.modified,
      probeId: fileProbe.id,
      probeSize: fileProbe.size,
      probeModified: fileProbe.modified,
      probeStatus: fileProbe.status,
      engineVersion: fileProbe.engineVersion,
    })
    .from(fileIndex)
    .leftJoin(
      fileProbe,
      and(
        eq(fileProbe.driveId, fileIndex.driveId),
        eq(fileProbe.path, fileIndex.path),
      ),
    )
    .where(videoFileCondition())
    .orderBy(desc(fileIndex.firstSeenAt), desc(fileIndex.modified));

  const candidates: DripCandidate[] = [];
  for (const row of rows) {
    if (candidates.length >= limit) break;

    const current =
      row.probeId != null &&
      isProbeCurrent(
        {
          size: row.probeSize ?? 0,
          modified: row.probeModified ?? "",
          engineVersion: row.engineVersion ?? "",
          status: (row.probeStatus ?? "failed") as FileProbeStatus,
        },
        {
          size: row.size,
          modified: row.modified?.toISOString() ?? "",
        },
      );
    if (current) continue;

    candidates.push({
      driveId: row.driveId,
      path: row.path,
      name: row.name,
      size: row.size,
      modified: row.modified,
    });
  }

  return candidates;
}

export interface DripRunState {
  running: boolean;
  lastRunAt: number | null;
  lastRunProcessed: number;
  lastRunSuccess: number;
  lastRunFailed: number;
}

let dripRunning = false;
let lastRunAt: number | null = null;
let lastRunProcessed = 0;
let lastRunSuccess = 0;
let lastRunFailed = 0;

export function getFileProbeDripRunState(): DripRunState {
  return {
    running: dripRunning,
    lastRunAt,
    lastRunProcessed,
    lastRunSuccess,
    lastRunFailed,
  };
}

export interface DripRunResult extends Omit<FileProbeBatchRefreshResult, "requested"> {
  skipped: "disabled" | "busy" | "not_due" | null;
}

export async function runFileProbeDripOnce(now = Date.now()): Promise<DripRunResult> {
  const settings = await getFileProbeSettings();
  if (!settings.dripEnabled) {
    return { skipped: "disabled", processed: 0, succeeded: 0, failed: 0 };
  }
  if (dripRunning) {
    return { skipped: "busy", processed: 0, succeeded: 0, failed: 0 };
  }
  if (
    lastRunAt != null &&
    now - lastRunAt < settings.dripIntervalMinutes * 60_000
  ) {
    return { skipped: "not_due", processed: 0, succeeded: 0, failed: 0 };
  }

  dripRunning = true;
  try {
    const candidates = await selectDripCandidates(settings.dripBatchSize);
    const limit = pLimit(DRIP_CONCURRENCY);
    let succeeded = 0;
    let failed = 0;

    await Promise.all(
      candidates.map((candidate) =>
        limit(async () => {
          await sleep(120);
          try {
            const meta = await getFileProbeMeta(candidate.driveId, candidate.path);
            if (meta.status === "failed") {
              failed += 1;
            } else {
              succeeded += 1;
            }
          } catch (error) {
            failed += 1;
            log.warn(
              `[滴灌探测] ${candidate.driveId}:${candidate.path} 失败: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        }),
      ),
    );

    lastRunAt = Date.now();
    lastRunProcessed = candidates.length;
    lastRunSuccess = succeeded;
    lastRunFailed = failed;

    if (candidates.length > 0) {
      log.info(
        `[滴灌探测] 本轮 ${candidates.length} 个，成功 ${succeeded}，失败 ${failed}`,
      );
    }

    return { skipped: null, processed: candidates.length, succeeded, failed };
  } finally {
    dripRunning = false;
  }
}

export function resetFileProbeDripStateForTest(): void {
  dripRunning = false;
  lastRunAt = null;
  lastRunProcessed = 0;
  lastRunSuccess = 0;
  lastRunFailed = 0;
}

let schedulerStarted = false;

export function startFileProbeDripScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;

  const tick = () => {
    void runFileProbeDripOnce().catch((error) => {
      log.error(error, "文件编码滴灌探测失败");
    });
  };

  const first = setTimeout(tick, 30_000);
  first.unref();
  const timer = setInterval(tick, 60_000);
  timer.unref();
}
