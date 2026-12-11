import pLimit from "p-limit";
import { and, count, desc, eq, isNull, like, or } from "drizzle-orm";
import type {
  AudioTrackInfo,
  FileProbeAdminItem,
  FileProbeAdminListData,
  FileProbeAdminStatus,
  FileProbeAdminSummary,
  FileProbeBatchRefreshResult,
  FileProbeCodecCount,
  FileProbeDripStatus,
  FileProbeMeta,
  FileProbeStatus,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { drives } from "../../../common/database/schema/drive.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { fileProbe } from "../../../common/database/schema/file-probe.js";
import { isVideoFileName } from "../../../common/media/video-file.js";
import { log } from "../../../common/tools/logger.js";
import { getFileProbeMeta } from "../anime/file-probe.js";
import {
  getFileProbeDripRunState,
  videoFileCondition,
} from "../anime/file-probe-jobs.js";
import { getFileProbeSettings } from "../anime/file-probe-settings.js";

const BATCH_HARD_CAP = 30;
const BATCH_CONCURRENCY = 2;
const PROBE_STATUSES: FileProbeStatus[] = ["ok", "partial", "unsupported", "failed"];

export interface ListFileProbeOptions {
  page: number;
  pageSize: number;
  status: FileProbeAdminStatus | "all";
  search?: string;
  driveId?: string;
}

export async function getFileProbeAdminSummary(): Promise<FileProbeAdminSummary> {
  const rows = await db
    .select({
      status: fileProbe.status,
      video: fileProbe.video,
      audio: fileProbe.audio,
    })
    .from(fileIndex)
    .leftJoin(
      fileProbe,
      and(
        eq(fileProbe.driveId, fileIndex.driveId),
        eq(fileProbe.path, fileIndex.path),
      ),
    )
    .where(videoFileCondition());

  const statusCounts: Record<FileProbeAdminStatus, number> = {
    ok: 0,
    partial: 0,
    unsupported: 0,
    failed: 0,
    unprobed: 0,
  };
  const videoCodecs = new Map<string, number>();
  const audioCodecs = new Map<string, number>();

  for (const row of rows) {
    const status = normalizeStatus(row.status);
    statusCounts[status] += 1;
    if (status === "unprobed") continue;

    const video = asJson<VideoTrackInfo>(row.video);
    if (video?.codec) {
      videoCodecs.set(video.codec, (videoCodecs.get(video.codec) ?? 0) + 1);
    }
    const audio = pickAudio(asJsonArray<AudioTrackInfo>(row.audio));
    if (audio?.codec) {
      audioCodecs.set(audio.codec, (audioCodecs.get(audio.codec) ?? 0) + 1);
    }
  }

  const settings = await getFileProbeSettings();
  const runState = getFileProbeDripRunState();
  const drip: FileProbeDripStatus = {
    enabled: settings.dripEnabled,
    intervalMinutes: settings.dripIntervalMinutes,
    batchSize: settings.dripBatchSize,
    running: runState.running,
    lastRunAt: runState.lastRunAt ? new Date(runState.lastRunAt).toISOString() : null,
    lastRunProcessed: runState.lastRunProcessed,
    lastRunSuccess: runState.lastRunSuccess,
    lastRunFailed: runState.lastRunFailed,
  };

  return {
    totalVideos: rows.length,
    statusCounts,
    videoCodecs: sortCodecCounts(videoCodecs),
    audioCodecs: sortCodecCounts(audioCodecs),
    drip,
  };
}

export async function listFileProbeAdmin(
  options: ListFileProbeOptions,
): Promise<FileProbeAdminListData> {
  const conditions = [videoFileCondition()];
  if (options.driveId) conditions.push(eq(fileIndex.driveId, options.driveId));
  if (options.search) {
    const keyword = `%${options.search}%`;
    conditions.push(
      or(like(fileIndex.name, keyword), like(fileIndex.path, keyword))!,
    );
  }
  if (options.status === "unprobed") {
    conditions.push(isNull(fileProbe.id));
  } else if (options.status !== "all") {
    conditions.push(eq(fileProbe.status, options.status));
  }
  const where = and(...conditions);
  const offset = (options.page - 1) * options.pageSize;

  const [totalRow] = await db
    .select({ value: count() })
    .from(fileIndex)
    .leftJoin(
      fileProbe,
      and(
        eq(fileProbe.driveId, fileIndex.driveId),
        eq(fileProbe.path, fileIndex.path),
      ),
    )
    .where(where);

  const rows = await db
    .select({
      id: fileIndex.id,
      driveId: fileIndex.driveId,
      driveName: drives.name,
      path: fileIndex.path,
      name: fileIndex.name,
      size: fileIndex.size,
      modified: fileIndex.modified,
      status: fileProbe.status,
      container: fileProbe.container,
      video: fileProbe.video,
      audio: fileProbe.audio,
      subtitles: fileProbe.subtitles,
      probedAt: fileProbe.probedAt,
      error: fileProbe.error,
    })
    .from(fileIndex)
    .leftJoin(
      fileProbe,
      and(
        eq(fileProbe.driveId, fileIndex.driveId),
        eq(fileProbe.path, fileIndex.path),
      ),
    )
    .leftJoin(drives, eq(drives.id, fileIndex.driveId))
    .where(where)
    .orderBy(desc(fileIndex.modified), desc(fileIndex.id))
    .limit(options.pageSize)
    .offset(offset);

  const items: FileProbeAdminItem[] = rows.map((row) => ({
    id: row.id,
    driveId: row.driveId,
    driveName: row.driveName ?? row.driveId,
    path: row.path,
    name: row.name,
    size: row.size,
    modified: row.modified?.toISOString() ?? null,
    status: normalizeStatus(row.status),
    container: row.container,
    videoSummary: summarizeVideo(asJson<VideoTrackInfo>(row.video)),
    audioSummary: summarizeAudio(asJsonArray<AudioTrackInfo>(row.audio)),
    subtitleSummary: summarizeSubtitles(asJsonArray<SubtitleTrackInfo>(row.subtitles)),
    probedAt: row.probedAt?.toISOString() ?? null,
    error: row.error,
  }));

  return { items, total: Number(totalRow?.value ?? 0) };
}

export async function refreshFileProbe(
  driveId: string,
  path: string,
): Promise<FileProbeMeta> {
  const [row] = await db
    .select({ name: fileIndex.name })
    .from(fileIndex)
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        eq(fileIndex.path, path),
        eq(fileIndex.deleted, 0),
      ),
    )
    .limit(1);

  if (!row || !isVideoFileName(row.name)) {
    throw new Error("文件不在有效视频索引中");
  }

  return getFileProbeMeta(driveId, path, { force: true });
}

export async function refreshFileProbeBatch(
  scope: "unprobed" | "failed",
  limit: number,
): Promise<FileProbeBatchRefreshResult> {
  const safeLimit = Math.min(Math.max(1, limit), BATCH_HARD_CAP);
  const conditions = [videoFileCondition()];
  if (scope === "unprobed") {
    conditions.push(isNull(fileProbe.id));
  } else {
    conditions.push(eq(fileProbe.status, "failed"));
  }

  const rows = await db
    .select({
      driveId: fileIndex.driveId,
      path: fileIndex.path,
      name: fileIndex.name,
    })
    .from(fileIndex)
    .leftJoin(
      fileProbe,
      and(
        eq(fileProbe.driveId, fileIndex.driveId),
        eq(fileProbe.path, fileIndex.path),
      ),
    )
    .where(and(...conditions))
    .orderBy(desc(fileIndex.firstSeenAt), desc(fileIndex.modified))
    .limit(safeLimit);

  const limitFn = pLimit(BATCH_CONCURRENCY);
  let succeeded = 0;
  let failed = 0;

  await Promise.all(
    rows.map((row) =>
      limitFn(async () => {
        try {
          const meta = await getFileProbeMeta(row.driveId, row.path, { force: true });
          if (meta.status === "failed") {
            failed += 1;
          } else {
            succeeded += 1;
          }
        } catch (error) {
          failed += 1;
          log.warn(
            `[后台探测] ${row.driveId}:${row.path} 失败: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }),
    ),
  );

  return {
    requested: rows.length,
    processed: rows.length,
    succeeded,
    failed,
  };
}

function normalizeStatus(status: string | null): FileProbeAdminStatus {
  return status && (PROBE_STATUSES as string[]).includes(status)
    ? (status as FileProbeStatus)
    : "unprobed";
}

function pickAudio(audio: AudioTrackInfo[]): AudioTrackInfo | null {
  return audio.find((track) => track.default) ?? audio[0] ?? null;
}

function videoLabel(video: VideoTrackInfo): string {
  switch (video.codec) {
    case "avc":
      return "H.264";
    case "hevc":
      return "HEVC";
    case "av1":
      return "AV1";
    case "vp9":
      return "VP9";
    case "vp8":
      return "VP8";
    case "prores":
      return "ProRes";
    default:
      return video.codec.toUpperCase() || "未知";
  }
}

function audioLabel(track: AudioTrackInfo): string {
  const codec = `${track.codec} ${track.codecString}`.toLowerCase();
  if (codec.includes("eac3") || codec.includes("ec-3")) return "EAC3";
  if (codec.includes("ac3") || codec.includes("ac-3")) return "AC3";
  if (codec.includes("dts")) return "DTS";
  if (codec.includes("truehd") || codec.includes("mlp")) return "TrueHD";
  if (codec.includes("aac") || codec.includes("mp4a")) return "AAC";
  if (codec.includes("flac")) return "FLAC";
  if (codec.includes("opus")) return "Opus";
  if (codec.includes("vorbis")) return "Vorbis";
  if (codec.includes("mp3")) return "MP3";
  return track.codec ? track.codec.toUpperCase() : "未知";
}

function summarizeVideo(video: VideoTrackInfo | null): string | null {
  if (!video) return null;
  const depth = video.bitDepth ? `${video.bitDepth}bit` : "";
  return `${videoLabel(video)}${depth ? ` ${depth}` : ""}`;
}

function summarizeAudio(audio: AudioTrackInfo[]): string | null {
  const track = pickAudio(audio);
  if (!track) return null;
  const channels = track.channels ? ` ${track.channels}ch` : "";
  const extra = audio.length > 1 ? ` +${audio.length - 1}` : "";
  return `${audioLabel(track)}${channels}${extra}`;
}

function summarizeSubtitles(subtitles: SubtitleTrackInfo[]): string | null {
  return subtitles.length > 0 ? `${subtitles.length} 条` : null;
}

function sortCodecCounts(counts: Map<string, number>): FileProbeCodecCount[] {
  return [...counts.entries()]
    .map(([codec, value]) => ({ codec, count: value }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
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
