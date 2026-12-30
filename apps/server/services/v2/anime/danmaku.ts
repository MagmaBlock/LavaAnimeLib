import { and, eq } from "drizzle-orm";
import { createHmac, timingSafeEqual } from "node:crypto";
import cache from "../../../common/cache.js";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { subjects } from "../../../common/database/schema/bangumi-subjects.js";
import {
  DanmakuNotConfiguredError,
  getDandanplayBangumi,
  getDandanplayComments,
  getDandanplayCredentials,
  searchDandanplayEpisodes,
  type DdpBangumiDetail,
  type DdpEpisode,
  type DdpSearchAnime,
} from "../../../common/api-clients/dandanplay.js";
import { refreshDanmakuSettings } from "./danmaku-settings.js";
import {
  convertDdpComments,
  parseBangumiSubjectId,
  type DanmakuCommentItem,
} from "../../../common/tools/danmaku.js";
import { denormalizeEpisodeNumber } from "../../../common/tools/episode-normalize.js";
import type {
  DanmakuMatchResult,
  DanmakuPool,
  DanmakuPoolListResult,
} from "@lavaanime/shared";

const HOUR = 60 * 60 * 1000;
/** 弹幕库映射与详情变化很慢 */
const DETAIL_TTL = 24 * HOUR;
/** 未匹配结果稍短，避免上游后续补录后长期失联 */
const MISSING_TTL = 6 * HOUR;
/** 搜索/剧集列表 */
const SEARCH_TTL = 12 * HOUR;
/** 弹幕时效性要求较高，且新番更新当天弹幕增长快 */
const COMMENT_TTL = 30 * 60 * 1000;
/** 单次匹配最多解析的候选番剧数量，控制上游调用量 */
const MAX_CANDIDATES = 8;

interface DanmakuCacheEntry {
  data?: unknown;
  expirationTime?: Date;
}

function danmakuCache(): Record<string, DanmakuCacheEntry> {
  if (!cache.dandanplay) cache.dandanplay = {};
  return cache.dandanplay as Record<string, DanmakuCacheEntry>;
}

/** 内存 TTL 缓存；同一 key 过期后重新加载。数据本身可以为 null。 */
function readCache<T>(key: string): T | undefined {
  const entry = danmakuCache()[key];
  if (entry?.expirationTime && entry.expirationTime > new Date()) {
    return entry.data as T;
  }
  return undefined;
}

function writeCache(key: string, data: unknown, ttl: number): void {
  danmakuCache()[key] = {
    data,
    expirationTime: new Date(Date.now() + ttl),
  };
}

/** 失败的加载不会写缓存，异常直接向上抛出。 */
async function cached<T>(
  key: string,
  ttl: number,
  load: () => Promise<T>
): Promise<T> {
  const hit = readCache<T>(key);
  if (hit !== undefined) return hit;
  const data = await load();
  writeCache(key, data, ttl);
  return data;
}

/**
 * 站点设置中的弹弹play 凭证是否可用。
 * 内部带 60s 内存缓存，后台保存设置时立即刷新。
 */
async function ensureDanmakuReady(): Promise<boolean> {
  await refreshDanmakuSettings();
  return getDandanplayCredentials() !== null;
}

export interface DanmakuContext {
  laID: number;
  bgmid: number | null;
  episodeStart: number | null;
  /** 用于搜索的标题候选（中文优先） */
  titles: string[];
}

/** 读取 laID 对应的 Bangumi ID、集数偏移与搜索标题 */
export async function getDanmakuContext(laID: number): Promise<DanmakuContext> {
  if (!Number.isFinite(laID)) throw new Error("ID 无法解析为数字或不存在");

  const [row] = await db
    .select({
      bgmid: anime.bgmid,
      name: anime.name,
      episode_start: anime.episode_start,
    })
    .from(anime)
    .where(and(eq(anime.id, laID), eq(anime.deleted, 0)))
    .limit(1);

  if (!row) throw new Error("番剧不存在");

  const bgmid = row.bgmid != null ? parseInt(String(row.bgmid), 10) : NaN;
  const bgmID = Number.isFinite(bgmid) && bgmid > 0 ? bgmid : null;

  const titles: string[] = [];
  if (bgmID != null) {
    const [subject] = await db
      .select({ name: subjects.name, name_cn: subjects.name_cn })
      .from(subjects)
      .where(eq(subjects.bgmid, bgmID))
      .limit(1);
    if (subject?.name_cn) titles.push(subject.name_cn);
    if (subject?.name) titles.push(subject.name);
  }
  if (row.name) titles.push(row.name);

  return {
    laID,
    bgmid: bgmID,
    episodeStart: row.episode_start ?? null,
    titles: [...new Set(titles.map((t) => t.trim()).filter(Boolean))],
  };
}

function subjectIdOf(detail: DdpBangumiDetail): number | null {
  const direct = parseBangumiSubjectId(detail.bangumiUrl);
  if (direct != null) return direct;
  const database = detail.onlineDatabases?.find((entry) =>
    /bangumi/i.test(entry.name ?? "")
  );
  return parseBangumiSubjectId(database?.url);
}

async function getDetailCached(animeId: string): Promise<DdpBangumiDetail | null> {
  return cached(`detail:${animeId}`, DETAIL_TTL, () =>
    getDandanplayBangumi(animeId)
  );
}

async function searchCached(keyword: string): Promise<DdpSearchAnime[]> {
  return cached(`search:${keyword}`, SEARCH_TTL, () =>
    searchDandanplayEpisodes(keyword)
  );
}

interface MatchedPool {
  animeId: string;
  animeTitle: string;
  imageUrl: string | null;
  episodes: DdpEpisode[];
}

/**
 * 通过标题搜索候选，再解析详情中的 bangumiUrl 与 bgmID 精确比对。
 * 标题可能命中多个条目，只有 bangumiUrl 指向的 bgm.tv 条目 ID 完全一致才算匹配。
 *
 * 命中结果缓存 24h；确认“无匹配”只缓存 6h；搜索全部失败则抛错且不写缓存。
 */
async function resolveMatchedPool(
  bgmID: number,
  titles: string[]
): Promise<MatchedPool | null> {
  const key = `map:${bgmID}`;
  const hit = readCache<MatchedPool | null>(key);
  if (hit !== undefined) return hit;

  if (titles.length === 0) {
    writeCache(key, null, MISSING_TTL);
    return null;
  }

  let searched = false;
  for (const keyword of titles) {
    let candidates: DdpSearchAnime[];
    try {
      candidates = await searchCached(keyword);
      searched = true;
    } catch {
      continue;
    }
    for (const candidate of candidates.slice(0, MAX_CANDIDATES)) {
      const detail = await getDetailCached(candidate.animeId);
      if (!detail) continue;
      if (subjectIdOf(detail) !== bgmID) continue;
      const pool: MatchedPool = {
        animeId: detail.animeId,
        animeTitle: detail.animeTitle || candidate.animeTitle,
        imageUrl: detail.imageUrl ?? candidate.imageUrl ?? null,
        episodes: detail.episodes,
      };
      writeCache(key, pool, DETAIL_TTL);
      return pool;
    }
  }

  if (!searched) throw new Error("弹幕库搜索失败");
  writeCache(key, null, MISSING_TTL);
  return null;
}

/**
 * 把绝对集号映射到弹弹play 的季内编号，返回所有可接受的等价值。
 * 例如 episode_start=13 时，"13" 同时尝试 "13" 与 "1"。
 */
function episodeNumberCandidates(
  episode: string,
  episodeStart: number | null
): Set<string> {
  const result = new Set<string>();
  const add = (value: string | number | undefined) => {
    if (value == null) return;
    const text = String(value).trim();
    if (text === "") return;
    result.add(text);
    const numeric = Number(text);
    if (Number.isFinite(numeric)) result.add(String(numeric));
  };

  add(episode);
  add(denormalizeEpisodeNumber(episode, episodeStart));
  return result;
}

function findEpisode(
  episodes: DdpEpisode[],
  episode: string,
  episodeStart: number | null
): DdpEpisode | null {
  const candidates = episodeNumberCandidates(episode, episodeStart);
  for (const item of episodes) {
    if (candidates.has(String(item.episodeNumber).trim())) return item;
  }
  return null;
}

/** 自动匹配：务必不阻塞播放，任何上游异常都降级为 available:false */
export async function matchDanmakuPool(
  laID: number,
  episode: string
): Promise<DanmakuMatchResult> {
  if (!(await ensureDanmakuReady())) {
    return { configured: false, available: false, reason: "not_configured" };
  }

  const context = await getDanmakuContext(laID);
  if (context.bgmid == null) {
    return { configured: true, available: false, reason: "no_bangumi" };
  }

  try {
    const matched = await resolveMatchedPool(context.bgmid, context.titles);
    if (!matched) {
      return {
        configured: true,
        available: false,
        reason: "not_matched",
        bgmID: context.bgmid,
      };
    }

    const target = findEpisode(matched.episodes, episode, context.episodeStart);
    if (!target) {
      return {
        configured: true,
        available: false,
        reason: "episode_not_found",
        bgmID: context.bgmid,
      };
    }

    return {
      configured: true,
      available: true,
      bgmID: context.bgmid,
      pool: {
        animeId: matched.animeId,
        animeTitle: matched.animeTitle,
        episodeId: target.episodeId,
        episodeNumber: target.episodeNumber,
        episodeTitle: target.episodeTitle,
        token: issuePoolToken(context.laID, matched.animeId),
      },
    };
  } catch (error) {
    return {
      configured: true,
      available: false,
      reason: "upstream_error",
      errorMessage: error instanceof Error ? error.message : String(error),
      bgmID: context.bgmid,
    };
  }
}

interface CandidatePools {
  pools: DanmakuPool[];
  /** 是否至少有一次搜索成功；全失败时由调用方决定是否报错 */
  searched: boolean;
}

/**
 * 弹幕池凭证：HMAC(laID:animeId)。
 * 让 /comment 无需重跑标题搜索即可确认"该弹幕池确实由本番剧的候选列表签发"，
 * 从而同时支持自动匹配与关键词手动选择的弹幕池。
 */
function issuePoolToken(laID: number, animeId: string): string {
  return createHmac("sha256", getDandanplayCredentials()?.appSecret ?? "")
    .update(`${laID}:${animeId}`)
    .digest("base64url");
}

function verifyPoolToken(laID: number, animeId: string, token: string): boolean {
  const expected = Buffer.from(issuePoolToken(laID, animeId));
  const received = Buffer.from(token);
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}

/**
 * 收集候选弹幕池：按标题（或关键词）搜索，并逐个解析详情以拿到 bangumiUrl。
 * 只返回与当前番剧同标题命中范围内的候选，用于匹配、手动选择与弹幕校验。
 */
async function collectCandidatePools(
  context: DanmakuContext,
  keyword?: string
): Promise<CandidatePools> {
  const keywords = keyword ? [keyword.trim()] : context.titles;
  const candidates = new Map<string, DdpSearchAnime>();
  let searched = false;

  for (const item of keywords) {
    if (!item) continue;
    try {
      for (const candidate of await searchCached(item)) {
        if (!candidates.has(candidate.animeId)) {
          candidates.set(candidate.animeId, candidate);
        }
      }
      searched = true;
    } catch {
      continue;
    }
  }

  const pools: DanmakuPool[] = [];
  for (const candidate of [...candidates.values()].slice(0, MAX_CANDIDATES * 2)) {
    const detail = await getDetailCached(candidate.animeId);
    if (!detail) continue;
    const bgmSubjectId = subjectIdOf(detail);
    pools.push({
      animeId: detail.animeId,
      animeTitle: detail.animeTitle || candidate.animeTitle,
      imageUrl: detail.imageUrl ?? candidate.imageUrl ?? null,
      bgmSubjectId,
      matched: bgmSubjectId != null && bgmSubjectId === context.bgmid,
      token: issuePoolToken(context.laID, detail.animeId),
      episodes: detail.episodes,
    });
  }

  return { pools, searched };
}

/**
 * 手动选择弹幕池：按标题（或用户关键词）返回候选番剧及其剧集。
 * 仅对有 Bangumi 关联的番剧开放，避免被当作通用弹幕代理。
 */
export async function listDanmakuPools(
  laID: number,
  keyword?: string
): Promise<DanmakuPoolListResult> {
  if (!(await ensureDanmakuReady())) {
    return { configured: false, pools: [] };
  }

  const context = await getDanmakuContext(laID);
  if (context.bgmid == null) {
    return { configured: true, pools: [] };
  }

  const { pools, searched } = await collectCandidatePools(context, keyword);
  const hasKeyword = keyword != null && keyword.trim() !== "";
  if (!searched && (hasKeyword || context.titles.length > 0)) {
    throw new Error("弹幕库搜索失败");
  }

  pools.sort((a, b) => Number(b.matched) - Number(a.matched));
  return {
    configured: true,
    bgmID: context.bgmid,
    matchedAnimeId: pools.find((pool) => pool.matched)?.animeId,
    pools,
  };
}

/**
 * 拉取并转换弹幕（带缓存）。
 *
 * 校验分两步：弹幕池凭证必须由本番剧签发（HMAC），且节目必须属于该弹幕池详情。
 * 不重跑标题搜索，因此关键词手动选出的弹幕池同样可用。
 */
export async function getDanmakuComments(
  laID: number,
  animeId: string,
  episodeId: string,
  token: string,
  chConvert: 0 | 1 | 2 = 0
): Promise<DanmakuCommentItem[]> {
  if (!(await ensureDanmakuReady())) throw new DanmakuNotConfiguredError();
  if (!/^\d+$/.test(episodeId) || !/^\d+$/.test(animeId)) {
    throw new Error("节目编号不合法");
  }
  if (!verifyPoolToken(laID, animeId, token)) {
    throw new Error("弹幕池校验失败");
  }

  const detail = await getDetailCached(animeId);
  const belongs = detail?.episodes.some(
    (episode) => episode.episodeId === episodeId
  );
  if (!belongs) throw new Error("弹幕池与当前番剧不匹配");

  return cached(`comment:${episodeId}:${chConvert}`, COMMENT_TTL, async () => {
    const comments = await getDandanplayComments(episodeId, chConvert);
    return convertDdpComments(comments);
  });
}
