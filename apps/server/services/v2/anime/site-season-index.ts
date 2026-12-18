import { and, desc, eq, like, or } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { drives } from "../../../common/database/schema/drive.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import {
  ANIME_YEAR_PATTERN,
  buildAnimeIdentityKey,
  normalizeAnimeKeyPart,
  normalizeAnimeYear,
} from "../../../common/tools/anime-identity.js";
import { log } from "../../../common/tools/logger.js";
import type { RawEpisodeFile } from "./airing-schedule-core.js";

/**
 * 共享季度文件索引缓存（首页追番动态 + 新番时间表共用）。
 *
 * 只读 MySQL `file_index`（不触碰任何云盘 driver / 扫盘），按
 * /年/分类/番剧/ 目录做身份归组；60s TTL、最多缓存 8 个季度索引。
 */
export const SEASON_EPISODE_INDEX_TTL_MS = 60_000;
const MAX_SEASON_FILES = 20_000;
const MAX_CACHED_SEASONS = 8;

export interface SeasonEpisodeIndex {
  seasonKey: string;
  filesByAnimeKey: Map<string, RawEpisodeFile[]>;
}

interface CacheEntry {
  expiresAt: number;
  data: SeasonEpisodeIndex;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<SeasonEpisodeIndex>>();
let generation = 0;

export function buildSeasonEpisodeKey(year: string, type: string): string {
  return `${normalizeAnimeYear(year)}/${normalizeAnimeKeyPart(type)}`;
}

export function invalidateSeasonEpisodeIndexCache(): void {
  generation++;
  cache.clear();
  inflight.clear();
}

function readCached(seasonKey: string): SeasonEpisodeIndex | null {
  const entry = cache.get(seasonKey);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    cache.delete(seasonKey);
    return null;
  }
  // 刷新 LRU 顺序
  cache.delete(seasonKey);
  cache.set(seasonKey, entry);
  return entry.data;
}

function writeCached(seasonKey: string, data: SeasonEpisodeIndex): void {
  cache.delete(seasonKey);
  cache.set(seasonKey, {
    expiresAt: Date.now() + SEASON_EPISODE_INDEX_TTL_MS,
    data,
  });
  while (cache.size > MAX_CACHED_SEASONS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

async function buildSeasonEpisodeIndex(
  season: { year: string; type: string },
  seasonKey: string
): Promise<SeasonEpisodeIndex> {
  const targetYear = normalizeAnimeYear(season.year);
  const typeText = season.type.trim();
  const yearForms = new Set<string>([season.year.trim(), targetYear]);
  const pathConditions = [...yearForms].map((year) =>
    like(fileIndex.path, `/${year}/${typeText}/%`)
  );

  const fileRows = await db
    .select({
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
        pathConditions.length === 1 ? pathConditions[0] : or(...pathConditions)
      )
    )
    .orderBy(desc(fileIndex.firstSeenAt), desc(fileIndex.id))
    .limit(MAX_SEASON_FILES);

  if (fileRows.length >= MAX_SEASON_FILES) {
    log.warn(
      `[site-season-index] 季度 ${seasonKey} 文件索引超过上限 ${MAX_SEASON_FILES}，结果可能被截断`
    );
  }

  const filesByAnimeKey = new Map<string, RawEpisodeFile[]>();
  for (const file of fileRows) {
    const segments = file.path.split("/").filter((segment) => segment.length > 0);
    if (segments.length < 4) continue;
    const [year, type, name] = segments;
    if (!ANIME_YEAR_PATTERN.test(year)) continue;

    const key = buildAnimeIdentityKey(year, type, name);
    let files = filesByAnimeKey.get(key);
    if (!files) {
      files = [];
      filesByAnimeKey.set(key, files);
    }
    files.push({
      relativePath: segments.slice(3).join("/"),
      name: file.name,
      firstSeenAt: file.firstSeenAt ? file.firstSeenAt.getTime() : null,
    });
  }

  return { seasonKey, filesByAnimeKey };
}

export async function getSeasonEpisodeIndex(season: {
  year: string;
  type: string;
}): Promise<SeasonEpisodeIndex> {
  const seasonKey = buildSeasonEpisodeKey(season.year, season.type);
  const cached = readCached(seasonKey);
  if (cached) return cached;

  const pending = inflight.get(seasonKey);
  if (pending) return pending;

  const currentGeneration = generation;
  const promise = buildSeasonEpisodeIndex(season, seasonKey)
    .then((data) => {
      if (generation === currentGeneration) writeCached(seasonKey, data);
      return data;
    })
    .finally(() => {
      if (inflight.get(seasonKey) === promise) inflight.delete(seasonKey);
    });

  inflight.set(seasonKey, promise);
  return promise;
}