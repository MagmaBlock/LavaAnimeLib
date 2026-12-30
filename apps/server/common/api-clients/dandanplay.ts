import axios from "axios";
import { createHash } from "node:crypto";

/** 默认上游地址；管理员可在后台改为镜像/代理地址 */
export const DEFAULT_DANDANPLAY_HOST = "https://api.dandanplay.net";

export interface DandanplayCredentials {
  host: string;
  appId: string;
  appSecret: string;
}

let credentials: DandanplayCredentials | null = null;

/**
 * 由 service 层在读取站点设置后注入（见 services/v2/anime/danmaku-settings.ts）。
 * common 层不直接读数据库，未注入即视为未配置。
 */
export function setDandanplayCredentials(value: DandanplayCredentials | null): void {
  credentials = value;
}

export function getDandanplayCredentials(): DandanplayCredentials | null {
  return credentials;
}

/** 未配置弹弹play 应用凭证 */
export class DanmakuNotConfiguredError extends Error {
  constructor() {
    super("弹幕功能未配置");
    this.name = "DanmakuNotConfiguredError";
  }
}

/** 弹弹play 返回业务错误或网络错误 */
export class DanmakuUpstreamError extends Error {
  readonly errorCode: number | null;
  constructor(message: string, errorCode: number | null = null) {
    super(message);
    this.name = "DanmakuUpstreamError";
    this.errorCode = errorCode;
  }
}

/**
 * 弹弹play 签名：base64(sha256(AppId + Timestamp + Path + AppSecret))，
 * Path 为不含域名与查询参数的接口路径（小写）。
 */
export function buildDanmakuSignature(
  appId: string,
  appSecret: string,
  timestamp: number,
  path: string
): string {
  const data = `${appId}${timestamp}${path.toLowerCase()}${appSecret}`;
  return createHash("sha256").update(data).digest("base64");
}

export const dandanplayAPI = axios.create({
  timeout: 15000,
  headers: { "User-Agent": "LavaAnimeLib/2.0" },
});

dandanplayAPI.interceptors.request.use((request) => {
  const current = credentials;
  if (!current) throw new DanmakuNotConfiguredError();
  request.baseURL = current.host;

  const path = (request.url ?? "").split("?")[0];
  const timestamp = Math.floor(Date.now() / 1000);
  request.headers.set(
    "X-Signature",
    buildDanmakuSignature(current.appId, current.appSecret, timestamp, path)
  );
  request.headers.set("X-AppId", current.appId);
  request.headers.set("X-Timestamp", String(timestamp));
  return request;
});

interface DanmakuEnvelope {
  success?: boolean;
  errorCode?: number;
  errorMessage?: string;
}

function ensureSuccess(body: DanmakuEnvelope | undefined, label: string): void {
  if (body && body.success === false) {
    throw new DanmakuUpstreamError(
      `${label}失败: ${body.errorMessage ?? "未知错误"}`,
      body.errorCode ?? null
    );
  }
}

export interface DdpEpisode {
  episodeId: string;
  episodeTitle: string;
  episodeNumber: string;
  lastWatched?: string | null;
  airDate?: string | null;
}

export interface DdpSearchAnime {
  animeId: string;
  animeTitle: string;
  type?: string;
  typeDescription?: string;
  imageUrl?: string | null;
  episodeCount?: number;
  episodes: DdpEpisode[];
}

export interface DdpBangumiDetail {
  animeId: string;
  animeTitle: string;
  imageUrl?: string | null;
  bangumiUrl?: string | null;
  onlineDatabases?: Array<{ name?: string; url?: string }> | null;
  isOnAir?: boolean;
  episodes: DdpEpisode[];
}

export interface DdpComment {
  cid?: number | string;
  /** "时间,模式,颜色,用户ID" */
  p: string;
  m: string;
}

interface RawDdpEpisode {
  episodeId?: number | string;
  episodeTitle?: string;
  episodeNumber?: string | number;
  lastWatched?: string | null;
  airDate?: string | null;
}

/** 节目编号为 64 位整数，统一在边界处转成字符串避免精度/类型问题 */
function normalizeEpisode(raw: RawDdpEpisode): DdpEpisode {
  return {
    episodeId: String(raw.episodeId),
    episodeTitle: raw.episodeTitle ?? "",
    episodeNumber: String(raw.episodeNumber ?? ""),
    lastWatched: raw.lastWatched ?? null,
    airDate: raw.airDate ?? null,
  };
}

/**
 * 标题搜索节目。传入 episode 时只返回命中的集。
 * 该接口为受限接口，必须携带应用签名。
 */
export async function searchDandanplayEpisodes(
  anime: string,
  episode?: string
): Promise<DdpSearchAnime[]> {
  const response = await dandanplayAPI.get("/api/v2/search/episodes", {
    params: { anime, episode },
  });
  const body = response.data as DanmakuEnvelope & {
    animes?: Array<Partial<DdpSearchAnime> & { episodes?: RawDdpEpisode[] }>;
  };
  ensureSuccess(body, "搜索弹幕库");
  return (body.animes ?? []).map((anime) => ({
    animeId: String(anime.animeId),
    animeTitle: anime.animeTitle ?? "",
    type: anime.type,
    typeDescription: anime.typeDescription,
    imageUrl: anime.imageUrl ?? null,
    episodeCount: anime.episodeCount,
    episodes: (anime.episodes ?? []).map(normalizeEpisode),
  }));
}

/** 番剧详情（含 bangumiUrl 与节目列表），用于与 Bangumi ID 精确比对 */
export async function getDandanplayBangumi(
  animeId: string
): Promise<DdpBangumiDetail | null> {
  const response = await dandanplayAPI.get(`/api/v2/bangumi/${animeId}`);
  const body = response.data as DanmakuEnvelope & {
    bangumi?: (Partial<DdpBangumiDetail> & { episodes?: RawDdpEpisode[] }) | null;
  };
  ensureSuccess(body, "获取弹幕库信息");
  if (!body.bangumi) return null;
  const bangumi = body.bangumi;
  return {
    animeId: String(bangumi.animeId ?? animeId),
    animeTitle: bangumi.animeTitle ?? "",
    imageUrl: bangumi.imageUrl ?? null,
    bangumiUrl: bangumi.bangumiUrl ?? null,
    onlineDatabases: bangumi.onlineDatabases ?? null,
    isOnAir: bangumi.isOnAir,
    episodes: (bangumi.episodes ?? []).map(normalizeEpisode),
  };
}

/** 拉取弹幕，withRelated=true 时合并第三方站点弹幕 */
export async function getDandanplayComments(
  episodeId: string,
  chConvert: 0 | 1 | 2 = 0
): Promise<DdpComment[]> {
  const response = await dandanplayAPI.get(`/api/v2/comment/${episodeId}`, {
    params: { withRelated: true, chConvert },
  });
  const body = response.data as DanmakuEnvelope & { comments?: DdpComment[] };
  ensureSuccess(body, "获取弹幕");
  return body.comments ?? [];
}
