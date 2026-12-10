import parseFileName from "anime-file-parser";
import { and, desc, eq, gte, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { anime } from "../../../common/database/schema/anime.js";
import { drives } from "../../../common/database/schema/drive.js";
import { subjects } from "../../../common/database/schema/bangumi-subjects.js";
import { uploadMessage } from "../../../common/database/schema/upload-message.js";
import { parseAnime, type RawAnimeRow } from "../parser/anime.js";
import { getSiteSetting } from "../site/setting.js";
import { normalizeEpisodeNumber } from "../../../common/tools/episode-normalize.js";
import type { FileParseResult } from "@lavaanime/shared";

export const RECENT_UPDATE_SOURCE_KEY = "recent_update_source";
export type RecentUpdateSource = "file_index" | "upload_message";

export interface RecentUpdateRecord {
  id: number;
  index: string;
  animeID: number | null;
  bangumiID: number | null;
  fileName: string | null;
  parseResult: FileParseResult;
  messageSentStatus: number;
  messageSkiped: number;
  uploadTime: Date;
  anime: Record<string, unknown> | null;
}

/** 首页只展示最近 30 天的内容，候选上限防止一次大批量入库把内存打满。 */
const RANGE_DAYS = 30;
const CANDIDATE_LIMIT = 800;
const LEGACY_LIMIT = 200;
const CACHE_TTL_MS = 60_000;

/** anime-file-parser 只认 mkv/mp4 为 video，这里用扩展名兜底其它容器。 */
const VIDEO_EXTENSIONS = new Set([
  "mkv",
  "mp4",
  "avi",
  "webm",
  "mov",
  "ts",
  "m2ts",
  "rmvb",
  "flv",
  "wmv",
]);

/** SP / OVA / NCOP 之类不按本篇集数合并。 */
const SPECIAL_FILE_PATTERN =
  /(^|[^a-z0-9])(sp\d*|specials?|ova\d*|oad\d*|ncop\d*|nced\d*|pv\d*|cm\d*)([^a-z0-9]|$)|特典|映像特典|无字幕/i;

const YEAR_PATTERN = /^\d{4}(?:年)?$/;

interface BaseEntry {
  id: number;
  index: string;
  relativePath: string;
  fileName: string;
  uploadTime: Date;
  animeRow: AnimeRow;
  parsed: FileParseResult;
}

type AnimeRow = typeof anime.$inferSelect;

let cachedFileBase: { expiresAt: number; items: RecentUpdateRecord[] } | null =
  null;
let cachedLegacyBase: { expiresAt: number; items: RecentUpdateRecord[] } | null =
  null;
let fileInflight: Promise<RecentUpdateRecord[]> | null = null;
let legacyInflight: Promise<RecentUpdateRecord[]> | null = null;
let cacheGeneration = 0;

/** 管理端保存相关设置、或需要强制刷新首页数据时调用。 */
export function invalidateRecentUpdateCache(): void {
  cacheGeneration++;
  cachedFileBase = null;
  cachedLegacyBase = null;
}

function normalizeSource(value: unknown): RecentUpdateSource {
  return value === "upload_message" ? "upload_message" : "file_index";
}

export async function getRecentUpdateSource(): Promise<RecentUpdateSource> {
  return normalizeSource(await getSiteSetting(RECENT_UPDATE_SOURCE_KEY));
}

function toBangumiID(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function splitFilePath(
  path: string
): { index: string; relativePath: string } | null {
  const segments = path.split("/").filter((segment) => segment.length > 0);
  if (segments.length < 4) return null;

  const [year, type, name] = segments;
  if (!YEAR_PATTERN.test(year)) return null;

  return {
    index: `${year}/${type}/${name}`,
    relativePath: segments.slice(3).join("/"),
  };
}

function isVideoFile(name: string, parsed: FileParseResult): boolean {
  if (parsed.extensionName?.type === "video") return true;
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_EXTENSIONS.has(extension);
}

function isSpecialFile(name: string, relativePath: string): boolean {
  return SPECIAL_FILE_PATTERN.test(`${relativePath}/${name}`);
}

/**
 * 把文件名解析成前端要的 parseResult。
 * - 集数按 anime.episode_start 归一化到绝对集号；
 * - SP/特典等不填集数，避免和本篇第 1 集错误合并；
 * - 明显超出总集数的数字（例如把 1080p 当成第 1080 集）也按无集号处理。
 */
function buildParseResult(
  name: string,
  relativePath: string,
  episodeStart: number | null,
  totalEpisodes: number | null
): FileParseResult | null {
  let parsed: FileParseResult;
  try {
    parsed = parseFileName(name) as FileParseResult;
  } catch {
    return null;
  }
  if (!parsed || !isVideoFile(name, parsed)) return null;

  let episode = parsed.episode ?? undefined;

  if (isSpecialFile(name, relativePath)) {
    episode = undefined;
  } else if (episode != null) {
    episode = normalizeEpisodeNumber(episode, episodeStart);
    const numeric = Number(episode);
    if (
      Number.isFinite(numeric) &&
      totalEpisodes != null &&
      totalEpisodes > 0 &&
      numeric > totalEpisodes + 12
    ) {
      episode = undefined;
    }
  }

  return { ...parsed, episode };
}

function mergeGroups(
  first: FileParseResult["groups"],
  second: FileParseResult["groups"]
): FileParseResult["groups"] {
  const merged = new Map<string, FileParseResult["groups"][number]>();
  for (const group of [...first, ...second]) {
    const key = `${group.result}|${group.raw}|${group.type}`;
    if (!merged.has(key)) merged.set(key, group);
  }
  return [...merged.values()];
}

function episodeSortValue(record: RecentUpdateRecord): number {
  const episode = record.parseResult.episode;
  if (episode == null || episode === "") return Number.POSITIVE_INFINITY;
  const numeric = Number(episode);
  return Number.isFinite(numeric) ? numeric : Number.POSITIVE_INFINITY;
}

function compareRecords(a: RecentUpdateRecord, b: RecentUpdateRecord): number {
  const byTime = b.uploadTime.getTime() - a.uploadTime.getTime();
  if (byTime !== 0) return byTime;

  // 同一批入库的时间相同：同一部番按集号升序，保证每次刷新顺序一致。
  const byIndex = a.index.localeCompare(b.index);
  if (byIndex !== 0) return byIndex;

  const episodeA = episodeSortValue(a);
  const episodeB = episodeSortValue(b);
  if (episodeA !== episodeB) return episodeA < episodeB ? -1 : 1;

  return a.id - b.id;
}

function groupByEpisode(
  records: RecentUpdateRecord[]
): RecentUpdateRecord[] {
  const grouped = new Map<string, RecentUpdateRecord>();

  for (const record of records) {
    const episode = record.parseResult.episode;
    const key =
      episode != null && episode !== ""
        ? `${record.index}#ep:${episode}`
        : // 无集号文件各自成卡，不互相合并
          `${record.index}#id:${record.id}`;

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        ...record,
        parseResult: { ...record.parseResult, groups: [...record.parseResult.groups] },
      });
      continue;
    }

    existing.parseResult.groups = mergeGroups(
      existing.parseResult.groups,
      record.parseResult.groups
    );

    // 同一集多个版本只保留最早出现的那次，避免换源把旧集顶到最前面。
    if (record.uploadTime.getTime() < existing.uploadTime.getTime()) {
      existing.id = record.id;
      existing.fileName = record.fileName;
      existing.uploadTime = record.uploadTime;
    }
  }

  return [...grouped.values()].sort(compareRecords);
}

async function loadAnimeEpisodeInfo(
  rows: AnimeRow[]
): Promise<Map<number, number | null>> {
  const bgmids = [
    ...new Set(
      rows
        .map((row) => Number.parseInt(row.bgmid ?? "", 10))
        .filter((id) => Number.isFinite(id) && id > 0)
    ),
  ];
  if (bgmids.length === 0) return new Map();

  const subjectRows = await db
    .select({ bgmid: subjects.bgmid, eps: subjects.eps })
    .from(subjects)
    .where(inArray(subjects.bgmid, bgmids));

  return new Map(subjectRows.map((row) => [row.bgmid, row.eps]));
}

async function parseAnimeRows(rows: AnimeRow[]): Promise<Map<number, Record<string, unknown>>> {
  if (rows.length === 0) return new Map();

  const parsed = await parseAnime(rows as unknown as RawAnimeRow[]);
  const byID = new Map<number, Record<string, unknown>>();
  for (const item of parsed) {
    byID.set(item.id, item as Record<string, unknown>);
  }
  return byID;
}

async function buildUploadMessageRecords(
  limit = LEGACY_LIMIT
): Promise<RecentUpdateRecord[]> {
  const rows = await db
    .select()
    .from(uploadMessage)
    .leftJoin(anime, eq(uploadMessage.animeID, anime.id))
    .where(
      and(
        isNotNull(uploadMessage.fileName),
        ne(uploadMessage.fileName, ""),
      )
    )
    .orderBy(desc(uploadMessage.uploadTime), desc(uploadMessage.id))
    .limit(limit);

  const animeRows = new Map<number, AnimeRow>();
  for (const row of rows) {
    if (row.anime) animeRows.set(row.anime.id, row.anime);
  }
  const parsedAnime = await parseAnimeRows([...animeRows.values()]);

  const records: RecentUpdateRecord[] = [];
  for (const row of rows) {
    const message = row.upload_message;
    const animeRow = row.anime;
    const fileName = message.fileName;
    if (!fileName) continue;

    let parsed: FileParseResult;
    try {
      parsed = parseFileName(fileName) as FileParseResult;
    } catch {
      continue;
    }

    const episodeStart = animeRow?.episode_start ?? null;
    const episode = parsed.episode
      ? normalizeEpisodeNumber(parsed.episode, episodeStart)
      : parsed.episode;

    records.push({
      id: message.id,
      index: message.index,
      animeID: message.animeID,
      bangumiID: message.bangumiID ?? null,
      fileName,
      parseResult: { ...parsed, episode },
      messageSentStatus: message.messageSentStatus,
      messageSkiped: message.messageSkiped,
      uploadTime: message.uploadTime ?? new Date(0),
      anime: animeRow ? parsedAnime.get(animeRow.id) ?? null : null,
    });
  }

  return records;
}

async function buildFileIndexRecords(): Promise<RecentUpdateRecord[]> {
  const cutoff = new Date(Date.now() - RANGE_DAYS * 24 * 60 * 60 * 1000);

  const candidates = await db
    .select({
      id: fileIndex.id,
      driveId: fileIndex.driveId,
      path: fileIndex.path,
      name: fileIndex.name,
      firstSeenAt: fileIndex.firstSeenAt,
    })
    .from(fileIndex)
    .innerJoin(
      drives,
      and(
        eq(drives.id, fileIndex.driveId),
        eq(drives.enabled, 1),
        eq(drives.librarySync, 1)
      )
    )
    .where(
      and(
        eq(fileIndex.deleted, 0),
        eq(fileIndex.type, "file"),
        isNotNull(fileIndex.firstSeenAt),
        gte(fileIndex.firstSeenAt, cutoff)
      )
    )
    .orderBy(desc(fileIndex.firstSeenAt), desc(fileIndex.id))
    .limit(CANDIDATE_LIMIT);

  if (candidates.length === 0) return [];

  const animeRows = await db
    .select()
    .from(anime)
    .where(eq(anime.deleted, 0));

  const animeByKey = new Map<string, AnimeRow>();
  for (const row of animeRows) {
    const key = `${row.year}/${row.type}/${row.name}`;
    const existing = animeByKey.get(key);
    if (!existing || row.id < existing.id) animeByKey.set(key, row);
  }

  const uniqueAnimeByID = new Map<number, AnimeRow>();
  for (const row of candidates) {
    const location = splitFilePath(row.path);
    if (!location) continue;
    const animeRow = animeByKey.get(location.index);
    if (animeRow) uniqueAnimeByID.set(animeRow.id, animeRow);
  }
  const uniqueAnime = [...uniqueAnimeByID.values()];

  const episodeInfo = await loadAnimeEpisodeInfo(uniqueAnime);
  const animeByID = new Map(uniqueAnime.map((row) => [row.id, row]));

  // 同一份文件在多个节点都有时，只保留最早看到的那次。
  const deduped = new Map<string, BaseEntry>();
  for (const row of candidates) {
    if (!row.firstSeenAt) continue;
    const location = splitFilePath(row.path);
    if (!location) continue;

    const animeRow = animeByKey.get(location.index);
    if (!animeRow) continue;

    const totalEpisodes =
      episodeInfo.get(Number.parseInt(animeRow.bgmid ?? "", 10)) ?? null;
    const parsed = buildParseResult(
      row.name,
      location.relativePath,
      animeRow.episode_start ?? null,
      totalEpisodes
    );
    if (!parsed) continue;

    const key = `${location.index}/${location.relativePath}`;
    const entry: BaseEntry = {
      id: row.id,
      index: location.index,
      relativePath: location.relativePath,
      fileName: row.name,
      uploadTime: row.firstSeenAt,
      animeRow,
      parsed,
    };

    const existing = deduped.get(key);
    if (!existing || entry.uploadTime.getTime() < existing.uploadTime.getTime()) {
      deduped.set(key, entry);
    }
  }

  const parsedAnime = await parseAnimeRows([...animeByID.values()]);

  const records: RecentUpdateRecord[] = [];
  for (const entry of deduped.values()) {
    const animeData = parsedAnime.get(entry.animeRow.id);
    if (!animeData) continue;

    records.push({
      id: entry.id,
      index: entry.index,
      animeID: entry.animeRow.id,
      bangumiID: toBangumiID(entry.animeRow.bgmid),
      fileName: entry.fileName,
      parseResult: entry.parsed,
      messageSentStatus: 0,
      messageSkiped: 0,
      uploadTime: entry.uploadTime,
      anime: animeData,
    });
  }

  return records.sort(compareRecords);
}

async function getLegacyBase(): Promise<RecentUpdateRecord[]> {
  if (cachedLegacyBase && Date.now() < cachedLegacyBase.expiresAt) {
    return cachedLegacyBase.items;
  }
  if (legacyInflight) return legacyInflight;

  const generation = cacheGeneration;
  const promise = buildUploadMessageRecords(LEGACY_LIMIT).then((items) => {
    if (generation === cacheGeneration) {
      cachedLegacyBase = { expiresAt: Date.now() + CACHE_TTL_MS, items };
    }
    return items;
  });

  legacyInflight = promise;
  const clear = () => {
    if (legacyInflight === promise) legacyInflight = null;
  };
  promise.then(clear, clear);
  return promise;
}

async function getFileIndexBase(): Promise<RecentUpdateRecord[]> {
  if (cachedFileBase && Date.now() < cachedFileBase.expiresAt) {
    return cachedFileBase.items;
  }
  if (fileInflight) return fileInflight;

  const generation = cacheGeneration;
  const promise = buildFileIndexRecords().then((items) => {
    if (generation === cacheGeneration) {
      cachedFileBase = { expiresAt: Date.now() + CACHE_TTL_MS, items };
    }
    return items;
  });

  fileInflight = promise;
  const clear = () => {
    if (fileInflight === promise) fileInflight = null;
  };
  // 同时挂成功/失败回调，避免 finally 产生未处理的 rejection。
  promise.then(clear, clear);
  return promise;
}

export async function getRecentUpdates(
  skip: number,
  take: number,
  ignoreDuplicate?: boolean
): Promise<RecentUpdateRecord[]> {
  const dedupe = ignoreDuplicate === true;
  const source = await getRecentUpdateSource();

  if (source === "upload_message") {
    const records =
      skip + take <= LEGACY_LIMIT
        ? await getLegacyBase()
        : await buildUploadMessageRecords(skip + take);
    const filtered = dedupe
      ? records.filter((record) => record.messageSkiped === 0)
      : records;
    return filtered.slice(skip, skip + take);
  }

  const records = await getFileIndexBase();
  const result = dedupe ? groupByEpisode(records) : records;
  return result.slice(skip, skip + take);
}
