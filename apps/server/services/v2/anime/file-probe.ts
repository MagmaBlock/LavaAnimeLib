import { and, eq, sql } from "drizzle-orm";
import pLimit from "p-limit";
import type {
  AudioTrackInfo,
  FileProbeMeta,
  FileProbeStatus,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { fileProbe } from "../../../common/database/schema/file-probe.js";
import { createDriver } from "../../../common/filesystem/factory.js";
import {
  PROBE_ENGINE,
  PROBE_ENGINE_VERSION,
  probeMediaMetadata,
} from "../../../common/media/media-probe.js";
import { isVideoFileName } from "../../../common/media/video-file.js";
import { ProbeFailure, ProbeRangeSource } from "../../../common/media/range-source.js";
import { getDrive } from "../drive/index.js";

const PROBE_TIMEOUT_MS = 35_000;
const FAILED_NEGATIVE_CACHE_MS = 10 * 60 * 1000;

const probeLimit = pLimit(3);
const inflight = new Map<string, Promise<FileProbeMeta>>();

export interface FileProbeOptions {
  /** 跳过正常缓存与失败负缓存，供管理端手动刷新使用 */
  force?: boolean;
}

export async function getFileProbeMeta(
  driveId: string,
  path: string,
  options: FileProbeOptions = {},
): Promise<FileProbeMeta> {
  if (!isVideoFileName(path)) {
    return createNonVideoMeta(driveId, path);
  }

  const force = options.force === true;
  const key = `${driveId}\u0000${path}\u0000${force ? "force" : "cached"}`;
  const existing = inflight.get(key);
  if (existing) return existing;

  const task = probeLimit(() => probeAndCache(driveId, path, force)).finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, task);
  return task;
}

export function isProbeCurrent(
  probe: {
    size: number;
    modified: string;
    engineVersion: string;
    status: FileProbeStatus;
  },
  index: { size: number; modified: string },
): boolean {
  return (
    probe.status !== "failed" &&
    probe.size === index.size &&
    probe.modified === index.modified &&
    (probe.status === "ok" || probe.engineVersion === PROBE_ENGINE_VERSION)
  );
}

function createNonVideoMeta(driveId: string, path: string): FileProbeMeta {
  return {
    driveId,
    path,
    size: 0,
    modified: null,
    container: null,
    durationMs: null,
    video: null,
    audio: [],
    subtitles: [],
    status: "unsupported",
    engine: PROBE_ENGINE,
    engineVersion: PROBE_ENGINE_VERSION,
    error: "非视频文件，跳过编码探测",
    probedAt: new Date().toISOString(),
  };
}

async function probeAndCache(
  driveId: string,
  filePath: string,
  force: boolean,
): Promise<FileProbeMeta> {
  const driveRecord = await getDrive(driveId);
  if (!driveRecord) throw new Error("存储节点不存在");

  const [indexRow] = await db
    .select({ size: fileIndex.size, modified: fileIndex.modified })
    .from(fileIndex)
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        eq(fileIndex.path, filePath),
        eq(fileIndex.deleted, 0),
      ),
    )
    .limit(1);

  const indexSize = indexRow?.size ?? 0;
  const modified = indexRow?.modified ? indexRow.modified.toISOString() : "";

  const [cachedRow] = await db
    .select()
    .from(fileProbe)
    .where(and(eq(fileProbe.driveId, driveId), eq(fileProbe.path, filePath)))
    .limit(1);

  if (!force && cachedRow && isCacheValid(cachedRow, indexSize, modified)) {
    const cached = mapProbeRow(cachedRow);
    if (cached.status !== "failed" || isFailedCacheFresh(cachedRow.probedAt)) {
      return cached;
    }
  }

  const values = {
    driveId,
    path: filePath,
    size: indexSize,
    modified,
    container: null as string | null,
    durationMs: null as number | null,
    video: null as VideoTrackInfo | null,
    audio: [] as AudioTrackInfo[],
    subtitles: [] as SubtitleTrackInfo[],
    status: "failed" as FileProbeStatus,
    engine: PROBE_ENGINE,
    engineVersion: PROBE_ENGINE_VERSION,
    error: null as string | null,
    probedAt: new Date(),
  };

  try {
    const driver = createDriver({ type: driveRecord.type, config: driveRecord.config });
    if (!driver.readRange) {
      values.status = "unsupported";
      values.error = "当前存储驱动不支持分片读取";
    } else {
      const source = await withTimeout(
        ProbeRangeSource.open(driver, filePath, indexSize),
        PROBE_TIMEOUT_MS,
      );
      if (values.size <= 0) values.size = source.size;

      const result = await withTimeout(probeMediaMetadata(source), PROBE_TIMEOUT_MS);
      values.container = result.container;
      values.durationMs = result.durationMs;
      values.video = result.video;
      values.audio = result.audio;
      values.subtitles = result.subtitles;
      values.status = result.status;
      values.error = result.error;
    }
  } catch (error) {
    values.status = error instanceof ProbeFailure && error.kind === "unsupported"
      ? "unsupported"
      : "failed";
    values.error = error instanceof Error ? error.message : String(error);
  }

  await db
    .insert(fileProbe)
    .values(values)
    .onDuplicateKeyUpdate({
      set: {
        size: sql`VALUES(\`size\`)`,
        modified: sql`VALUES(\`modified\`)`,
        container: sql`VALUES(\`container\`)`,
        durationMs: sql`VALUES(\`duration_ms\`)`,
        video: sql`VALUES(\`video\`)`,
        audio: sql`VALUES(\`audio\`)`,
        subtitles: sql`VALUES(\`subtitles\`)`,
        status: sql`VALUES(\`status\`)`,
        engine: sql`VALUES(\`engine\`)`,
        engineVersion: sql`VALUES(\`engine_version\`)`,
        error: sql`VALUES(\`error\`)`,
        probedAt: sql`VALUES(\`probed_at\`)`,
      },
    });

  return {
    driveId,
    path: filePath,
    size: values.size,
    modified: modified || null,
    container: values.container,
    durationMs: values.durationMs,
    video: values.video,
    audio: values.audio,
    subtitles: values.subtitles,
    status: values.status,
    engine: values.engine,
    engineVersion: values.engineVersion,
    error: values.error,
    probedAt: values.probedAt.toISOString(),
  };
}

function isCacheValid(
  row: typeof fileProbe.$inferSelect,
  size: number,
  modified: string,
): boolean {
  if (row.size !== size || row.modified !== modified) return false;
  // 已成功的探测结果与文件内容一致时继续复用，避免升级探测引擎后全量重探
  return row.status === "ok" || row.engineVersion === PROBE_ENGINE_VERSION;
}

function isFailedCacheFresh(probedAt: Date): boolean {
  return Date.now() - probedAt.getTime() < FAILED_NEGATIVE_CACHE_MS;
}

function mapProbeRow(row: typeof fileProbe.$inferSelect): FileProbeMeta {
  return {
    driveId: row.driveId,
    path: row.path,
    size: row.size,
    modified: row.modified || null,
    container: row.container,
    durationMs: row.durationMs,
    video: asJson<VideoTrackInfo>(row.video),
    audio: asJsonArray<AudioTrackInfo>(row.audio),
    subtitles: asJsonArray<SubtitleTrackInfo>(row.subtitles),
    status: row.status as FileProbeStatus,
    engine: row.engine,
    engineVersion: row.engineVersion,
    error: row.error,
    probedAt: row.probedAt.toISOString(),
  };
}

function asJson<T>(value: unknown): T | null {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return asJson<T>(value.toString("utf8"));
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? (value as T) : null;
}

function asJsonArray<T>(value: unknown): T[] {
  const parsed = asJson<T[]>(value);
  return Array.isArray(parsed) ? parsed : [];
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new ProbeFailure("failed", "probe_timeout", "探测超时"));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
