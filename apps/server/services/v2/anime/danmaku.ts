import { and, eq } from "drizzle-orm";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  isAnimeCoreDanmakuSource,
  isDanmakuSourceAllowed,
  isPreferredDanmakuSource,
} from "@lavaanime/shared";
import type {
  DanmakuComment,
  DanmakuCommentResult,
  DanmakuMatchResult,
  DanmakuPoolCandidate,
  DanmakuPoolEpisodesResult,
  DanmakuPoolListResult,
  DanmakuPoolRef,
  DanmakuUnavailableReason,
} from "@lavaanime/shared";
import cache from "../../../common/cache.js";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { subjects } from "../../../common/database/schema/bangumi-subjects.js";
import {
  DanmakuDisabledError,
  DanmakuEpisodeGoneError,
  DanmakuNotConfiguredError,
  DanmakuRateLimitError,
  getDandanplayBangumi,
  getDandanplayComments,
  getDandanplayCredentials,
  matchDandanplayFile,
  searchDandanplayAnime,
  type DdpBangumiDetail,
  type DdpEpisode,
  type DdpMatchItem,
  type DdpSearchAnime,
} from "../../../common/api-clients/dandanplay.js";
import {
  cleanTitleForSearch,
  convertDdpComments,
  extractEpisodeNumberFromTitle,
  parseBangumiSubjectId,
  parseDanmuApiAnimeTitle,
  parseSeasonFromTitle,
  scoreAnimeCandidate,
  DANMAKU_SCORE_THRESHOLD,
} from "../../../common/tools/danmaku.js";
import { denormalizeEpisodeNumber } from "../../../common/tools/episode-normalize.js";
import {
  getDanmakuUpstreamMode,
  isDanmakuConfigured,
  refreshDanmakuSettings,
  type StoredDanmakuSettings,
} from "./danmaku-settings.js";

const HOUR = 60 * 60 * 1000;
/** 命中的弹幕池映射缓存 6h */
const MAP_TTL = 6 * HOUR;
/** 未命中映射短缓存 1h，避免新番补录后长期失联 */
const MAP_MISS_TTL = 1 * HOUR;
/** 详情 / 搜索缓存 12h */
const DETAIL_TTL = 12 * HOUR;
const SEARCH_TTL = 12 * HOUR;
/** 单次候选收集上限，控制上游调用量 */
const MAX_CANDIDATES = 12;
/** 官方模式最多核对详情的候选数量 */
const MAX_DETAIL_CHECKS = 3;
/** 弹幕凭证有效期 24h */
const TOKEN_TTL_SECONDS = 24 * 60 * 60;

interface DanmakuCacheEntry {
  data?: unknown;
  expirationTime?: Date;
}

function danmakuCache(): Record<string, DanmakuCacheEntry> {
  if (!cache.dandanplay) cache.dandanplay = {};
  return cache.dandanplay as Record<string, DanmakuCacheEntry>;
}

function readCache<T>(key: string): T | undefined {
  const entry = danmakuCache()[key];
  if (!entry) return undefined;
  if (entry.expirationTime && !(entry.expirationTime > new Date())) {
    delete danmakuCache()[key];
    return undefined;
  }
  return entry.data as T;
}

function writeCache(key: string, data: unknown, ttl: number): void {
  danmakuCache()[key] = {
    data,
    expirationTime: new Date(Date.now() + ttl),
  };
}

function deleteCache(key: string): void {
  delete danmakuCache()[key];
}

export interface DanmakuContext {
  laID: number;
  bgmid: number | null;
  episodeStart: number | null;
  year: number | null;
  /** 用于搜索的标题候选（中文优先，去重并清理发布组标签） */
  titles: string[];
}

function parseYearFromText(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /(19|20)\d{2}/.exec(value);
  if (!match) return null;
  const year = parseInt(match[0], 10);
  return Number.isFinite(year) ? year : null;
}

/** 去掉 anime.name 尾部与 bgmid 相同的站点编号后缀（如 "标题 568244" → "标题"） */
function stripSiteIdSuffix(raw: string, bgmID: number | null): string {
  const text = raw.trim();
  if (bgmID == null) return text;
  const match = /\s+(\d+)\s*$/.exec(text);
  if (!match || match[1] !== String(bgmID)) return text;
  return text.slice(0, match.index).trim();
}

/** 读取 laID 对应的 Bangumi ID、集数偏移、年份与搜索标题 */
export async function getDanmakuContext(laID: number): Promise<DanmakuContext> {
  if (!Number.isFinite(laID)) throw new Error("ID 无法解析为数字或不存在");

  const [row] = await db
    .select({
      bgmid: anime.bgmid,
      name: anime.name,
      title: anime.title,
      year: anime.year,
      episode_start: anime.episode_start,
    })
    .from(anime)
    .where(and(eq(anime.id, laID), eq(anime.deleted, 0)))
    .limit(1);

  if (!row) throw new Error("番剧不存在");

  const bgmid = row.bgmid != null ? parseInt(String(row.bgmid), 10) : NaN;
  const bgmID = Number.isFinite(bgmid) && bgmid > 0 ? bgmid : null;

  const rawTitles: string[] = [];
  let subjectYear: number | null = null;
  if (bgmID != null) {
    const [subject] = await db
      .select({
        name: subjects.name,
        name_cn: subjects.name_cn,
        date: subjects.date,
      })
      .from(subjects)
      .where(eq(subjects.bgmid, bgmID))
      .limit(1);
    if (subject?.name_cn) rawTitles.push(subject.name_cn);
    if (subject?.name) rawTitles.push(subject.name);
    subjectYear = parseYearFromText(subject?.date ?? null);
  }
  if (row.name) rawTitles.push(stripSiteIdSuffix(row.name, bgmID));
  if (row.title) rawTitles.push(row.title);

  const titles: string[] = [];
  for (const raw of rawTitles) {
    const cleaned = cleanTitleForSearch(raw) || raw.trim();
    if (cleaned && !titles.includes(cleaned)) titles.push(cleaned);
  }

  return {
    laID,
    bgmid: bgmID,
    episodeStart: row.episode_start ?? null,
    year: subjectYear ?? parseYearFromText(row.year),
    titles,
  };
}

function subjectIdOf(detail: DdpBangumiDetail): number | null {
  const direct = parseBangumiSubjectId(detail.bangumiUrl);
  if (direct != null) return direct;
  const database = detail.onlineDatabases?.find((entry) =>
    /bangumi/i.test(entry.name ?? ""),
  );
  return parseBangumiSubjectId(database?.url);
}

async function getDetailCached(animeId: string): Promise<DdpBangumiDetail | null> {
  const key = `detail:${animeId}`;
  const hit = readCache<DdpBangumiDetail>(key);
  if (hit !== undefined) return hit;
  const detail = await getDandanplayBangumi(animeId);
  if (!detail) {
    deleteCache(key);
    return null;
  }
  writeCache(key, detail, DETAIL_TTL);
  return detail;
}

async function searchCached(
  keyword: string,
  options: { season?: number; episode?: number } = {},
): Promise<DdpSearchAnime[]> {
  const key = `search:${keyword}:${options.season ?? ""}:${options.episode ?? ""}`;
  const hit = readCache<DdpSearchAnime[]>(key);
  if (hit !== undefined) return hit;
  const data = await searchDandanplayAnime(keyword, options);
  writeCache(key, data, SEARCH_TTL);
  return data;
}

function cleanAnimeTitle(raw: string | null | undefined): string {
  const parsed = parseDanmuApiAnimeTitle(raw ?? "");
  return parsed.title || (raw ?? "").trim();
}

/* ============================ 无状态弹幕凭证 ============================ */

export interface EpisodeTokenPayload {
  v: 1;
  /** anime.id */
  lid: number;
  /** 弹弹play / danmu_api 番剧 ID */
  aid: string;
  /** 剧集 ID */
  eid: string;
  /** 签发时对应的站内剧集号（用于 404 时定位 map 缓存 key） */
  ep: string | null;
  /** 签发时的 episode_start */
  es: number | null;
  /** 过期时间（秒级 Unix 时间戳） */
  exp: number;
}

function tokenSecretOf(): string {
  const credentials = getDandanplayCredentials();
  if (!credentials) throw new DanmakuNotConfiguredError();
  const secret = credentials.appSecret || credentials.tokenSecret;
  if (!secret) throw new Error("弹幕凭证密钥缺失");
  return secret;
}

function signPayload(payloadPart: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadPart).digest("base64url");
}

export function issueEpisodeToken(params: {
  laID: number;
  animeId: string;
  episodeId: string;
  episode: string | null;
  episodeStart: number | null;
}): string {
  const payload: EpisodeTokenPayload = {
    v: 1,
    lid: params.laID,
    aid: params.animeId,
    eid: params.episodeId,
    ep: params.episode,
    es: params.episodeStart,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  };
  const payloadPart = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signature = signPayload(payloadPart, tokenSecretOf());
  return `${payloadPart}.${signature}`;
}

export function verifyEpisodeToken(token: string): EpisodeTokenPayload {
  if (typeof token !== "string") throw new Error("弹幕凭证无效");
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("弹幕凭证无效");
  }
  const [payloadPart, signaturePart] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(payloadPart) || !/^[A-Za-z0-9_-]+$/.test(signaturePart)) {
    throw new Error("弹幕凭证无效");
  }
  const expected = signPayload(payloadPart, tokenSecretOf());
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(signaturePart);
  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    throw new Error("弹幕凭证无效");
  }

  let payload: EpisodeTokenPayload;
  try {
    payload = JSON.parse(
      Buffer.from(payloadPart, "base64url").toString("utf8"),
    ) as EpisodeTokenPayload;
  } catch {
    throw new Error("弹幕凭证无效");
  }
  if (
    !payload ||
    payload.v !== 1 ||
    typeof payload.lid !== "number" ||
    !Number.isInteger(payload.lid) ||
    typeof payload.aid !== "string" ||
    typeof payload.eid !== "string" ||
    !/^\d+$/.test(payload.aid) ||
    !/^\d+$/.test(payload.eid) ||
    (payload.ep !== null && typeof payload.ep !== "string") ||
    (payload.es !== null && typeof payload.es !== "number") ||
    typeof payload.exp !== "number"
  ) {
    throw new Error("弹幕凭证无效");
  }
  if (payload.exp <= Math.floor(Date.now() / 1000)) {
    throw new Error("弹幕凭证已过期");
  }
  return payload;
}

/* ============================ 候选解析与打分 ============================ */

interface ParsedCandidate {
  raw: DdpSearchAnime;
  animeId: string;
  animeTitle: string;
  title: string;
  year: number | null;
  source: string | null;
  typeDescription: string | null;
  imageUrl: string | null;
  episodeCount: number | null;
  aliases: string[];
  bgmSubjectId: number | null;
}

function parseSearchCandidate(raw: DdpSearchAnime): ParsedCandidate {
  const parsedTitle = parseDanmuApiAnimeTitle(raw.animeTitle);
  const yearFromStart = parseYearFromText(raw.startDate ?? null);
  return {
    raw,
    animeId: raw.animeId,
    animeTitle: raw.animeTitle,
    title: parsedTitle.title || raw.animeTitle,
    year: parsedTitle.year ?? yearFromStart,
    source: parsedTitle.source ?? raw.source ?? null,
    typeDescription: parsedTitle.typeDescription ?? raw.typeDescription ?? null,
    imageUrl: raw.imageUrl ?? null,
    episodeCount: raw.episodeCount ?? null,
    aliases: raw.aliases ?? [],
    bgmSubjectId: null,
  };
}

function canonicalEpisodeToken(value: string | number | null | undefined): string {
  if (value == null) return "";
  const text = String(value).trim();
  if (!text) return "";
  const match = /^0*(\d+)(\.\d+)?$/.exec(text);
  if (!match) return text;
  if (match[2]) {
    const fraction = match[2].replace(/0+$/, "");
    return fraction === "." ? match[1] : `${parseInt(match[1], 10)}${fraction}`;
  }
  return String(parseInt(match[1], 10));
}

function canonicalEpisodeCandidates(
  values: Array<string | number | null | undefined>,
): Set<string> {
  const result = new Set<string>();
  for (const value of values) {
    if (value == null) continue;
    const text = String(value).trim();
    if (!text) continue;
    result.add(text);
    const canonical = canonicalEpisodeToken(text);
    if (canonical) result.add(canonical);
  }
  return result;
}

function findEpisodeByNumber(
  episodes: DdpEpisode[],
  candidates: Set<string>,
): DdpEpisode | null {
  if (candidates.size === 0) return null;
  for (const item of episodes) {
    const canonical = canonicalEpisodeToken(item.episodeNumber);
    if (canonical && candidates.has(canonical)) return item;
  }
  return null;
}

function findEpisodeByTitleNumber(
  episodes: DdpEpisode[],
  candidates: Set<string>,
): DdpEpisode | null {
  if (candidates.size === 0) return null;
  for (const item of episodes) {
    const extracted = extractEpisodeNumberFromTitle(item.episodeTitle);
    if (!extracted) continue;
    const canonical = canonicalEpisodeToken(extracted);
    if (canonical && candidates.has(canonical)) return item;
  }
  return null;
}

/**
 * 三级找集：
 * 1. episodeNumber 精确匹配（优先季内换算值，再绝对集号；03 与 3 归一）；
 * 2. episodeTitle 中 extractEpisodeNumberFromTitle 命中（同样优先季内换算值，
 *    避免把标题含绝对集号的特别篇误当正片）；
 * 3. 顺序回退：仅当 episodeNumber 全为空或全为顺序数字时按季内集号下标取。
 */
export function findEpisodeInDetail(
  episodes: DdpEpisode[],
  episode: string,
  episodeStart: number | null,
): DdpEpisode | null {
  if (!Array.isArray(episodes) || episodes.length === 0) return null;
  const rawCandidates = canonicalEpisodeCandidates([episode]);
  const inSeason = denormalizeEpisodeNumber(episode, episodeStart);
  const inSeasonCandidates = canonicalEpisodeCandidates([inSeason]);

  const byNumbers =
    findEpisodeByNumber(episodes, inSeasonCandidates) ??
    findEpisodeByNumber(episodes, rawCandidates);
  if (byNumbers) return byNumbers;

  const byTitles =
    findEpisodeByTitleNumber(episodes, inSeasonCandidates) ??
    findEpisodeByTitleNumber(episodes, rawCandidates);
  if (byTitles) return byTitles;

  const episodeInSeason = inSeason ?? episode.trim();
  const target = Number(episodeInSeason);
  if (!Number.isFinite(target) || target < 1 || !Number.isInteger(target)) {
    return null;
  }
  if (episodes.length < target) return null;

  const allEmpty = episodes.every((item) => String(item.episodeNumber ?? "").trim() === "");
  const allSequential = episodes.every((item, index) => {
    const raw = String(item.episodeNumber ?? "").trim();
    if (!raw) return false;
    const numeric = Number(raw);
    return Number.isFinite(numeric) && Math.abs(numeric - (index + 1)) < 1e-9;
  });
  if (allEmpty || allSequential) return episodes[target - 1] ?? null;
  return null;
}

/** 匹配项集号核验：episodeTitle 含明确数字集号且与目标不符则视为不匹配（合集区间标题按范围内处理） */
function isMatchEpisodeConsistent(
  match: DdpMatchItem,
  episodeInSeason: string,
): boolean {
  const extracted = extractEpisodeNumberFromTitle(match.episodeTitle);
  if (!extracted) return true;
  const target = Number(episodeInSeason);
  if (!Number.isFinite(target)) return true;

  const rangeMatch = /第?\s*(\d+(?:\.\d+)?)\s*[-~～至到]\s*(\d+(?:\.\d+)?)\s*[话集回]/.exec(
    match.episodeTitle,
  );
  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      return target >= start && target <= end;
    }
  }

  const extractedNumber = Number(extracted);
  if (!Number.isFinite(extractedNumber)) return true;
  return Math.abs(extractedNumber - target) < 1e-9;
}

function padTwo(value: string): string {
  const text = value.trim();
  return /^\d+$/.test(text) ? text.padStart(2, "0") : text;
}

/** 仅返回标题里显式出现的季号；未知季号返回 null，绝不默认成第 1 季 */
function detectSeason(context: DanmakuContext): number | null {
  for (const title of context.titles) {
    const season = parseSeasonFromTitle(title);
    if (season != null) return season;
  }
  return null;
}

function buildMatchFileNames(
  context: DanmakuContext,
  episodeInSeason: string,
): string[] {
  const explicitSeason = detectSeason(context);
  // 无显式季号但 episode_start > 1：明显不是第一季（续篇/最终季/反击篇等），
  // 不强行拼 S01 误导 danmu_api 的 S1 校验，交给策略 B 搜索 + 打分校准。
  if (
    explicitSeason == null &&
    context.episodeStart != null &&
    context.episodeStart > 1
  ) {
    return [];
  }
  const season = explicitSeason ?? 1;
  const episodeText = padTwo(episodeInSeason);
  const fileNames: string[] = [];
  for (const title of context.titles.slice(0, 2)) {
    const clean = cleanTitleForSearch(title) || title.trim();
    if (!clean) continue;
    const yearPart = context.year != null ? ` (${context.year})` : "";
    const name = `${clean}${yearPart} S${padTwo(String(season))}E${episodeText}.mkv`;
    if (!fileNames.includes(name)) fileNames.push(name);
  }
  return fileNames;
}

interface ResolvedPool {
  animeId: string;
  animeTitle: string;
  source: string | null;
  episodeId: string;
  episodeNumber: string;
  episodeTitle: string;
}

function resolvePoolFromMatch(
  match: DdpMatchItem,
  episodeInSeason: string,
  source: string | null = null,
): ResolvedPool {
  return {
    animeId: match.animeId,
    animeTitle: cleanAnimeTitle(match.animeTitle) || match.animeTitle,
    source,
    episodeId: match.episodeId,
    episodeNumber: episodeInSeason,
    episodeTitle: match.episodeTitle ?? "",
  };
}

function toPoolCandidate(
  candidate: ParsedCandidate,
  score: number,
  matched: boolean,
): DanmakuPoolCandidate {
  return {
    animeId: candidate.animeId,
    animeTitle: candidate.animeTitle,
    title: candidate.title || candidate.animeTitle,
    year: candidate.year,
    source: candidate.source,
    typeDescription: candidate.typeDescription,
    imageUrl: candidate.imageUrl,
    episodeCount: candidate.episodeCount,
    bgmSubjectId: candidate.bgmSubjectId,
    matched,
    score,
  };
}

/* ============================ 自动匹配主流程 ============================ */

interface MapCacheMatched extends ResolvedPool {
  matched: true;
}

interface MapCacheMissing {
  matched: false;
  reason: "not_matched" | "episode_not_found";
}

type MapCacheValue = MapCacheMatched | MapCacheMissing;

function mapCacheKey(
  laID: number,
  episode: string,
  episodeStart: number | null,
): string {
  return `map:${laID}:${episode}:${episodeStart ?? 0}`;
}

function unavailableResult(
  base: { configured: boolean; enabled: boolean; bgmID: number | null },
  reason: DanmakuUnavailableReason,
  errorMessage?: string,
): DanmakuMatchResult {
  return {
    ...base,
    available: false,
    reason,
    ...(errorMessage ? { errorMessage } : {}),
  };
}

async function issueTokenForPool(
  context: DanmakuContext,
  pool: ResolvedPool,
  episode: string,
): Promise<DanmakuPoolRef> {
  return {
    ...pool,
    token: issueEpisodeToken({
      laID: context.laID,
      animeId: pool.animeId,
      episodeId: pool.episodeId,
      episode,
      episodeStart: context.episodeStart,
    }),
  };
}

interface FileNameMatchResult {
  pool: ResolvedPool;
  /** 是否命中动漫原生 / 主流优先平台；非优先平台可继续用策略 B 寻找更优渠道 */
  preferred: boolean;
}

/**
 * 策略 A：POST /api/v2/match，最多 2 个带季号/集号的文件名变体，命中后轻核验集号。
 * 同一批 matches 内按标题、年份和渠道加权选出最佳项；若只命中 migu / 360 等非动漫优先平台，
 * 返回 preferred=false，由调用方用策略 B 搜索动漫常用平台并保留该结果作为回退。
 */
async function tryMatchByFileName(
  context: DanmakuContext,
  settings: StoredDanmakuSettings,
  episodeInSeason: string,
): Promise<FileNameMatchResult | null> {
  const upstreamMode = getDanmakuUpstreamMode(settings);
  for (const fileName of buildMatchFileNames(context, episodeInSeason)) {
    const result = await matchDandanplayFile(fileName);
    if (!result.matches.length) continue;
    const numericEpisode = Number(episodeInSeason);
    const ranked = result.matches
      .slice(0, 5)
      .filter((match) => isMatchEpisodeConsistent(match, episodeInSeason))
      .map((match) => {
        const parsed = parseDanmuApiAnimeTitle(match.animeTitle);
        const score = scoreAnimeCandidate(
          {
            title: parsed.title || match.animeTitle,
            year: parsed.year,
            source: parsed.source,
          },
          {
            titles: context.titles,
            year: context.year,
            bgmID: context.bgmid,
            episodeInSeason: Number.isFinite(numericEpisode)
              ? numericEpisode
              : null,
          },
        );
        return { match, parsed, score };
      })
      .filter(
        ({ parsed }) =>
          upstreamMode !== "self_hosted" ||
          isDanmakuSourceAllowed(parsed.source, settings.allowedSources),
      )
      .sort((a, b) => {
        const aCore = isAnimeCoreDanmakuSource(a.parsed.source);
        const bCore = isAnimeCoreDanmakuSource(b.parsed.source);
        if (aCore !== bCore) return aCore ? -1 : 1;
        return b.score - a.score;
      });
    if (!ranked.length) continue;
    const top = ranked[0];
    return {
      pool: resolvePoolFromMatch(top.match, episodeInSeason, top.parsed.source),
      preferred: isPreferredDanmakuSource(top.parsed.source),
    };
  }
  return null;
}

interface ScoredCandidate {
  candidate: ParsedCandidate;
  score: number;
  detail: DdpBangumiDetail | null;
}

interface RankableCandidate {
  candidate: Pick<ParsedCandidate, "source">;
  score: number;
}

/**
 * 候选排序：先让达到匹配阈值的候选排在低置信候选之前；
 * 同为达标候选时，二次元核心源（bilibili / bahamut / dandan）绝对优先于
 * tencent / iqiyi / youku / renren 等综合视频站；同梯队再按分数、标题排序。
 */
function compareRankableCandidates(a: RankableCandidate, b: RankableCandidate): number {
  const aPass = a.score >= DANMAKU_SCORE_THRESHOLD;
  const bPass = b.score >= DANMAKU_SCORE_THRESHOLD;
  if (aPass !== bPass) return aPass ? -1 : 1;
  const aCore = isAnimeCoreDanmakuSource(a.candidate.source);
  const bCore = isAnimeCoreDanmakuSource(b.candidate.source);
  if (aCore !== bCore) return aCore ? -1 : 1;
  return b.score - a.score;
}

function scoreParsedCandidate(
  candidate: ParsedCandidate,
  context: DanmakuContext,
  episodeInSeason: string,
): number {
  const episodeText = episodeInSeason.trim();
  const numericEpisode = episodeText === "" ? NaN : Number(episodeText);
  return scoreAnimeCandidate(
    {
      title: candidate.title || candidate.animeTitle,
      aliases: candidate.aliases,
      year: candidate.year,
      source: candidate.source,
      episodeCount: candidate.episodeCount,
      bgmSubjectId: candidate.bgmSubjectId,
    },
    {
      titles: context.titles,
      year: context.year,
      bgmID: context.bgmid,
      episodeInSeason: Number.isFinite(numericEpisode) ? numericEpisode : null,
    },
  );
}

/**
 * 策略 B：GET /api/v2/search/anime 标题搜索 + 候选评分。
 * - 最多 3 个标题候选依次搜索；有高置信候选时提前停止，降低自建 danmu_api 限流风险；
 * - 官方模式对 Top 3 候选拉详情核对 subjectIdOf(detail) === bgmid；
 * - 按 episodeNumber -> episodeTitle 提取集号 -> 顺序下标三级找集。
 */
async function tryMatchBySearch(
  context: DanmakuContext,
  settings: StoredDanmakuSettings,
  episodeInSeason: string,
  episodeRaw: string,
): Promise<{ pool: ResolvedPool | null; episodeNotFound: boolean }> {
  const upstreamMode = getDanmakuUpstreamMode(settings);
  const keywords = context.titles.slice(0, 3);
  if (keywords.length === 0) return { pool: null, episodeNotFound: false };

  const numericEpisode = Number(episodeInSeason);
  const explicitSeason = detectSeason(context);
  const selfHostedOptions: { season?: number; episode?: number } = {};
  if (explicitSeason != null) selfHostedOptions.season = explicitSeason;
  if (Number.isFinite(numericEpisode)) selfHostedOptions.episode = numericEpisode;
  const searchOptions: { season?: number; episode?: number } =
    upstreamMode === "self_hosted" ? selfHostedOptions : {};
  const noSeasonOptions: { episode?: number } = Number.isFinite(numericEpisode)
    ? { episode: numericEpisode }
    : {};

  const candidates = new Map<string, ParsedCandidate>();
  const detailChecked = new Map<string, DdpBangumiDetail | null>();
  let searchedAtLeastOnce = false;
  let lastError: unknown = null;

  function collectCandidates(items: DdpSearchAnime[]): number {
    let accepted = 0;
    for (const raw of items) {
      if (!raw.animeId) continue;
      const parsedCandidate = parseSearchCandidate(raw);
      if (
        upstreamMode === "self_hosted" &&
        !isDanmakuSourceAllowed(
          parsedCandidate.source,
          settings.allowedSources,
        )
      ) {
        continue;
      }
      accepted++;
      if (candidates.size >= MAX_CANDIDATES || candidates.has(raw.animeId)) {
        continue;
      }
      candidates.set(raw.animeId, parsedCandidate);
    }
    return accepted;
  }

  async function detailFor(candidateId: string): Promise<DdpBangumiDetail | null> {
    if (detailChecked.has(candidateId)) return detailChecked.get(candidateId) ?? null;
    try {
      const detail = await getDetailCached(candidateId);
      detailChecked.set(candidateId, detail);
      return detail;
    } catch (error) {
      if (error instanceof DanmakuRateLimitError) throw error;
      detailChecked.set(candidateId, null);
      lastError = error;
      return null;
    }
  }

  async function rankAndCheckDetails(): Promise<ScoredCandidate[]> {
    const parsed = [...candidates.values()];
    const baseScored = parsed
      .map((candidate) => ({
        candidate,
        score: scoreParsedCandidate(candidate, context, episodeInSeason),
      }))
      .sort(compareRankableCandidates);

    if (upstreamMode === "official") {
      for (const item of baseScored.slice(0, MAX_DETAIL_CHECKS)) {
        const detail = await detailFor(item.candidate.animeId);
        if (detail) {
          item.candidate.bgmSubjectId = subjectIdOf(detail);
        }
      }
    }

    return baseScored
      .map((item) => ({
        candidate: item.candidate,
        score: scoreParsedCandidate(item.candidate, context, episodeInSeason),
        detail: detailChecked.get(item.candidate.animeId) ?? null,
      }))
      .sort(compareRankableCandidates);
  }

  for (const keyword of keywords) {
    if (!keyword) continue;
    let items: DdpSearchAnime[];
    try {
      items = await searchCached(keyword, searchOptions);
      searchedAtLeastOnce = true;
    } catch (error) {
      if (error instanceof DanmakuRateLimitError) throw error;
      lastError = error;
      continue;
    }
    let accepted = collectCandidates(items);

    // 带 season 过滤可能误杀改译名/无季号的候选（如《药屋少女的呢喃 续篇》）：
    // 当前关键词有效候选为 0 时自动降级为不带 season 再搜一次，交给本地打分器。
    if (
      upstreamMode === "self_hosted" &&
      searchOptions.season != null &&
      accepted === 0
    ) {
      try {
        items = await searchCached(keyword, noSeasonOptions);
        collectCandidates(items);
      } catch (error) {
        if (error instanceof DanmakuRateLimitError) throw error;
        lastError = error;
      }
    }
    if (candidates.size === 0) continue;

    const ranked = await rankAndCheckDetails();
    const top = ranked[0];
    if (!top) continue;

    // 官方模式：详情明确核对到同一个 bgm.tv 条目，直接命中，不再消耗后续标题搜索
    if (
      upstreamMode === "official" &&
      context.bgmid != null &&
      top.candidate.bgmSubjectId === context.bgmid &&
      top.score >= DANMAKU_SCORE_THRESHOLD
    ) {
      return resolveFromRanked(
        ranked,
        context,
        episodeInSeason,
        episodeRaw,
        true,
      );
    }

    // 自建模式：通常第一个中文标题即可给出高置信候选，避免触发 1 分钟 3 次限流
    if (upstreamMode === "self_hosted" && top.score >= 60) {
      return resolveFromRanked(
        ranked,
        context,
        episodeInSeason,
        episodeRaw,
        false,
      );
    }
  }

  if (!searchedAtLeastOnce) {
    if (lastError instanceof DanmakuRateLimitError) throw lastError;
    throw lastError instanceof Error ? lastError : new Error("弹幕库搜索失败");
  }

  const ranked = await rankAndCheckDetails();
  return resolveFromRanked(
    ranked,
    context,
    episodeInSeason,
    episodeRaw,
    upstreamMode === "official",
  );
}

async function resolveFromRanked(
  ranked: ScoredCandidate[],
  context: DanmakuContext,
  episodeInSeason: string,
  episodeRaw: string,
  requireBgmMatch: boolean,
): Promise<{ pool: ResolvedPool | null; episodeNotFound: boolean }> {
  let sawEpisodeNotFound = false;
  let fetchedDetailCount = 0;
  let detailError: unknown = null;

  for (const item of ranked) {
    if (item.score < DANMAKU_SCORE_THRESHOLD) break;
    if (
      requireBgmMatch &&
      context.bgmid != null &&
      item.candidate.bgmSubjectId !== context.bgmid
    ) {
      continue;
    }

    let detail = item.detail;
    if (!detail) {
      try {
        detail = await getDetailCached(item.candidate.animeId);
      } catch (error) {
        if (error instanceof DanmakuRateLimitError) throw error;
        detailError = error;
        continue;
      }
    }
    if (!detail) continue;
    fetchedDetailCount++;

    const target =
      findEpisodeInDetail(detail.episodes, episodeRaw, context.episodeStart) ??
      findEpisodeInDetail(detail.episodes, episodeInSeason, null);
    if (!target) {
      sawEpisodeNotFound = true;
      continue;
    }

    return {
      pool: {
        animeId: detail.animeId || item.candidate.animeId,
        animeTitle:
          cleanAnimeTitle(detail.animeTitle) ||
          item.candidate.title ||
          item.candidate.animeTitle,
        source: item.candidate.source ?? null,
        episodeId: target.episodeId,
        episodeNumber: target.episodeNumber || episodeInSeason,
        episodeTitle: target.episodeTitle ?? "",
      },
      episodeNotFound: false,
    };
  }

  if (!sawEpisodeNotFound && fetchedDetailCount === 0 && detailError) {
    throw detailError;
  }
  return { pool: null, episodeNotFound: sawEpisodeNotFound };
}

/**
 * 自动匹配：仅绑定 Bangumi 的番剧开放；任何上游异常都降级为 available:false，不阻塞播放。
 * 注意：bgmid == null 时严格返回 { configured, enabled, available:false, reason:"no_bangumi", bgmID:null }。
 */
export async function matchDanmakuPool(
  laID: number,
  episode: string,
): Promise<DanmakuMatchResult> {
  const settings = await refreshDanmakuSettings();
  const context = await getDanmakuContext(laID);
  const configured = isDanmakuConfigured(settings);
  const enabled = settings.enabled;
  const base = { configured, enabled, bgmID: context.bgmid };

  if (!enabled) {
    return unavailableResult(base, "disabled");
  }
  if (!configured) {
    return unavailableResult(base, "not_configured");
  }
  if (context.bgmid == null) {
    return unavailableResult({ ...base, bgmID: null }, "no_bangumi");
  }

  const episodeRaw = String(episode ?? "").trim();
  if (!episodeRaw) {
    return unavailableResult(base, "episode_not_found");
  }

  const mapKey = mapCacheKey(laID, episodeRaw, context.episodeStart);
  const cachedMap = readCache<MapCacheValue>(mapKey);
  if (cachedMap !== undefined) {
    if (cachedMap.matched) {
      const pool: ResolvedPool = {
        animeId: cachedMap.animeId,
        animeTitle: cachedMap.animeTitle,
        source: cachedMap.source ?? null,
        episodeId: cachedMap.episodeId,
        episodeNumber: cachedMap.episodeNumber,
        episodeTitle: cachedMap.episodeTitle,
      };
      return {
        ...base,
        available: true,
        pool: await issueTokenForPool(context, pool, episodeRaw),
      };
    }
    return unavailableResult(base, cachedMap.reason);
  }

  const episodeInSeason =
    denormalizeEpisodeNumber(episodeRaw, context.episodeStart) ?? episodeRaw;

  let resolved: ResolvedPool | null = null;
  let episodeNotFound = false;
  let fileNameFallback: ResolvedPool | null = null;

  try {
    // 策略 A：文件名自动匹配
    try {
      const fileNameMatch = await tryMatchByFileName(
        context,
        settings,
        episodeInSeason,
      );
      if (fileNameMatch) {
        if (fileNameMatch.preferred) {
          resolved = fileNameMatch.pool;
        } else {
          fileNameFallback = fileNameMatch.pool;
        }
      }
    } catch (error) {
      if (error instanceof DanmakuRateLimitError) {
        return unavailableResult(base, "rate_limited", error.message);
      }
      // 策略 A 失败继续走策略 B
    }

    // 策略 B：标题搜索 + 评分 + 详情三级找集。
    // 若策略 A 只命中未在白名单内的渠道（如 migu / 360），已在策略 A 过滤并回退这里；
    // 若策略 A 命中综合视频站（tencent / iqiyi 等），继续搜索以便优先选到 bilibili / bahamut / dandan；
    // 策略 B 找不到或请求异常时仍回退到策略 A 的有效结果。
    if (!resolved) {
      try {
        const fallback = await tryMatchBySearch(
          context,
          settings,
          episodeInSeason,
          episodeRaw,
        );
        resolved = fallback.pool;
        episodeNotFound = fallback.episodeNotFound;
      } catch (error) {
        if (!fileNameFallback) throw error;
      }
      if (!resolved && fileNameFallback) {
        resolved = fileNameFallback;
        episodeNotFound = false;
      }
    }
  } catch (error) {
    if (error instanceof DanmakuRateLimitError) {
      return unavailableResult(base, "rate_limited", error.message);
    }
    return unavailableResult(
      base,
      "upstream_error",
      error instanceof Error ? error.message : String(error),
    );
  }

  if (resolved) {
    writeCache(mapKey, { matched: true, ...resolved }, MAP_TTL);
    return {
      ...base,
      available: true,
      pool: await issueTokenForPool(context, resolved, episodeRaw),
    };
  }

  const reason: "not_matched" | "episode_not_found" = episodeNotFound
    ? "episode_not_found"
    : "not_matched";
  writeCache(mapKey, { matched: false, reason }, MAP_MISS_TTL);
  return unavailableResult(base, reason);
}

/* ============================ 换源面板：候选与剧集 ============================ */

function emptyPoolList(
  settings: StoredDanmakuSettings,
  context: DanmakuContext,
  keyword?: string,
): DanmakuPoolListResult {
  return {
    configured: isDanmakuConfigured(settings),
    enabled: settings.enabled,
    bgmID: context.bgmid,
    ...(keyword ? { keyword } : {}),
    suggestedAnimeId: null,
    matchedAnimeId: null,
    pools: [],
  };
}

/**
 * 换源面板候选列表：
 * - 仅绑定 Bangumi 的番剧开放，bgmID == null 直接返回空池；
 * - 官方模式对 Top 3 候选拉详情核对 subjectIdOf === bgmid；自建模式不拉详情，靠标题/年份/来源打分。
 */
export async function listDanmakuPoolCandidates(
  laID: number,
  keyword?: string,
): Promise<DanmakuPoolListResult> {
  const settings = await refreshDanmakuSettings();
  const context = await getDanmakuContext(laID);
  const trimmedKeyword = typeof keyword === "string" ? keyword.trim() : "";

  if (!settings.enabled) return emptyPoolList(settings, context, trimmedKeyword);

  // 保守策略：无 Bangumi 关联的番剧不开放弹幕，也不请求上游
  if (context.bgmid == null) return emptyPoolList(settings, context, trimmedKeyword);
  if (!isDanmakuConfigured(settings)) {
    return emptyPoolList(settings, context, trimmedKeyword);
  }

  const keywords = trimmedKeyword ? [trimmedKeyword] : context.titles.slice(0, 3);
  if (keywords.length === 0) return emptyPoolList(settings, context, trimmedKeyword);

  const upstreamMode = getDanmakuUpstreamMode(settings);
  const candidates = new Map<string, ParsedCandidate>();
  let searched = false;
  let lastError: unknown = null;

  for (const item of keywords) {
    let results: DdpSearchAnime[];
    try {
      results = await searchCached(item);
      searched = true;
    } catch (error) {
      lastError = error;
      continue;
    }
    for (const raw of results) {
      if (candidates.size >= MAX_CANDIDATES) break;
      if (!raw.animeId || candidates.has(raw.animeId)) continue;
      const parsedCandidate = parseSearchCandidate(raw);
      if (
        upstreamMode === "self_hosted" &&
        !isDanmakuSourceAllowed(parsedCandidate.source, settings.allowedSources)
      ) {
        continue;
      }
      candidates.set(raw.animeId, parsedCandidate);
    }
    // 有关键词时只搜一次；默认标题搜索时拿到高置信候选即可停止，减少慢查询与限流
    if (trimmedKeyword) break;
    const confident = [...candidates.values()].some(
      (candidate) =>
        scoreParsedCandidate(candidate, context, "") >= DANMAKU_SCORE_THRESHOLD,
    );
    if (confident) break;
  }

  if (!searched) {
    if (lastError instanceof DanmakuRateLimitError) {
      throw new Error("弹幕库搜索失败：弹幕源请求过于频繁，请稍后再试");
    }
    throw new Error("弹幕库搜索失败");
  }

  const parsed = [...candidates.values()];
  const baseScored = parsed
    .map((candidate) => ({
      candidate,
      score: scoreParsedCandidate(
        candidate,
        context,
        "",
      ),
    }))
    .sort(compareRankableCandidates);

  if (upstreamMode === "official") {
    for (const item of baseScored.slice(0, MAX_DETAIL_CHECKS)) {
      try {
        const detail = await getDetailCached(item.candidate.animeId);
        if (detail) {
          item.candidate.bgmSubjectId = subjectIdOf(detail);
        }
      } catch {
        // 详情失败不阻塞候选列表，按未知 bgmSubjectId 处理
      }
    }
  }

  const scored = baseScored
    .map((item) => ({
      candidate: item.candidate,
      score: scoreParsedCandidate(item.candidate, context, ""),
    }))
    .sort(compareRankableCandidates);

  const suggestedAnimeId = scored[0]?.candidate.animeId ?? null;
  let matchedAnimeId: string | null = null;
  if (upstreamMode === "official") {
    matchedAnimeId =
      scored.find(
        (item) =>
          item.candidate.bgmSubjectId != null &&
          item.candidate.bgmSubjectId === context.bgmid,
      )?.candidate.animeId ?? null;
  } else {
    matchedAnimeId =
      scored[0] && scored[0].score >= DANMAKU_SCORE_THRESHOLD
        ? scored[0].candidate.animeId
        : null;
  }

  const pools = scored
    .map((item) =>
      toPoolCandidate(
        item.candidate,
        item.score,
        item.candidate.animeId === matchedAnimeId,
      ),
    )
    .sort(
      (a, b) =>
        Number(b.matched) - Number(a.matched) ||
        compareRankableCandidates(
          { candidate: a, score: a.score },
          { candidate: b, score: b.score },
        ) ||
        a.title.localeCompare(b.title, "zh-CN"),
    );

  return {
    configured: true,
    enabled: true,
    bgmID: context.bgmid,
    ...(trimmedKeyword ? { keyword: trimmedKeyword } : {}),
    suggestedAnimeId,
    matchedAnimeId,
    pools,
  };
}

/**
 * 懒加载指定候选弹幕池的剧集列表，并为每集签发无状态凭证 token。
 * 无 Bangumi 关联的番剧直接返回空剧集（保守限制，不请求上游）。
 */
export async function listDanmakuPoolEpisodes(
  laID: number,
  animeId: string,
  episode?: string,
): Promise<DanmakuPoolEpisodesResult> {
  const settings = await refreshDanmakuSettings();
  const context = await getDanmakuContext(laID);

  if (!settings.enabled) throw new DanmakuDisabledError();
  if (!isDanmakuConfigured(settings)) throw new DanmakuNotConfiguredError();
  if (context.bgmid == null) {
    return {
      animeId,
      animeTitle: "",
      matchedEpisodeId: null,
      episodes: [],
    };
  }
  if (!/^\d+$/.test(animeId)) throw new Error("弹幕池编号不合法");

  const detail = await getDetailCached(animeId);
  if (!detail) throw new Error("弹幕池不存在或已失效，请重新搜索");

  const episodeContext = typeof episode === "string" ? episode.trim() : "";
  const resolvedAnimeId = detail.animeId || animeId;
  const episodes = detail.episodes
    .filter((item) => item.episodeId && /^\d+$/.test(item.episodeId))
    .map((item) => ({
      episodeId: item.episodeId,
      episodeNumber: item.episodeNumber,
      episodeTitle: item.episodeTitle,
      token: issueEpisodeToken({
        laID,
        animeId: resolvedAnimeId,
        episodeId: item.episodeId,
        episode: episodeContext || item.episodeNumber || null,
        episodeStart: context.episodeStart,
      }),
    }));

  const matchedEpisodeId = episodeContext
    ? (findEpisodeInDetail(detail.episodes, episodeContext, context.episodeStart)
        ?.episodeId ?? null)
    : null;

  return {
    animeId: resolvedAnimeId,
    animeTitle: cleanAnimeTitle(detail.animeTitle) || detail.animeTitle,
    matchedEpisodeId,
    episodes,
  };
}

/* ============================ 弹幕评论 ============================ */

/**
 * 拉取并转换弹幕：
 * - 校验无状态签名 token 与番剧/剧集归属（不重查 detail，comment 接口零映射查询）；
 * - 上游 404（danmu_api 重启漂移）清除对应 map/detail 缓存并抛 DanmakuEpisodeGoneError，
 *   由控制器返回 400 "DANMAKU_EPISODE_EXPIRED"，前端 useDanmaku 自动重匹配一次；
 * - 缓存 TTL 取 settings.cacheTtlMinutes，key 含 episodeId + chConvert + upstreamMode。
 */
export async function getDanmakuComments(
  laID: number,
  animeId: string,
  episodeId: string,
  token: string,
): Promise<DanmakuCommentResult> {
  const settings = await refreshDanmakuSettings();
  if (!settings.enabled) throw new DanmakuDisabledError();
  if (!isDanmakuConfigured(settings)) throw new DanmakuNotConfiguredError();

  if (!/^\d+$/.test(animeId) || !/^\d+$/.test(episodeId)) {
    throw new Error("弹幕节目编号不合法");
  }

  const payload = verifyEpisodeToken(token);
  if (payload.lid !== laID || payload.aid !== animeId) {
    throw new Error("弹幕凭证与当前番剧不匹配");
  }
  if (payload.eid !== episodeId) {
    throw new Error("弹幕凭证与当前剧集不匹配");
  }

  const upstreamMode = getDanmakuUpstreamMode(settings);
  const cacheKey = `comment:${episodeId}:${settings.chConvert}:${upstreamMode}`;
  const cachedComments = readCache<DanmakuComment[]>(cacheKey);
  if (cachedComments !== undefined) {
    return {
      episodeId,
      count: cachedComments.length,
      comments: cachedComments,
    };
  }

  let rawComments: Awaited<ReturnType<typeof getDandanplayComments>>;
  try {
    rawComments = await getDandanplayComments(episodeId, settings.chConvert);
  } catch (error) {
    if (error instanceof DanmakuEpisodeGoneError) {
      // danmu_api 重启导致 episodeId 漂移：清掉对应 map 缓存与详情缓存，让前端重匹配一次
      if (payload.ep) {
        deleteCache(mapCacheKey(payload.lid, payload.ep, payload.es));
      } else {
        // 兜底清理该番剧所有 map 缓存（正常情况下 token 必带 ep）
        const prefix = `map:${payload.lid}:`;
        for (const key of Object.keys(danmakuCache())) {
          if (key.startsWith(prefix)) deleteCache(key);
        }
      }
      deleteCache(`detail:${payload.aid}`);
      deleteCache(cacheKey);
      throw error;
    }
    throw error;
  }

  const comments = convertDdpComments(rawComments);
  const ttlMs = settings.cacheTtlMinutes * 60 * 1000;
  writeCache(cacheKey, comments, ttlMs);
  return {
    episodeId,
    count: comments.length,
    comments,
  };
}
