import axios, { type AxiosRequestConfig } from "axios";
import { createHash } from "node:crypto";
import {
  isOfficialDandanplayHost,
  joinUpstreamUrl,
  normalizeBaseUrl,
} from "../tools/danmaku.js";

export { DEFAULT_DANDANPLAY_BASE_URL } from "../tools/danmaku.js";

export interface DandanplayCredentials {
  baseUrl: string;
  appId: string;
  appSecret: string;
  /** true = 带 X-AppId/X-Timestamp/X-Signature 官方签名；false = 自建 danmu_api 免签名 */
  signMode: boolean;
  /** 服务端内部持久化随机密钥，用于无状态弹幕凭证 HMAC */
  tokenSecret: string;
}

let credentials: DandanplayCredentials | null = null;

/**
 * 由 service 层在读取站点设置后注入（见 services/v2/anime/danmaku-settings.ts）。
 * common 层不直接读数据库，未注入即视为未配置。
 */
export function setDandanplayCredentials(
  value: DandanplayCredentials | null,
): void {
  credentials = value;
}

export function getDandanplayCredentials(): DandanplayCredentials | null {
  return credentials;
}

/** 未配置弹幕源 */
export class DanmakuNotConfiguredError extends Error {
  constructor(message = "弹幕功能未配置") {
    super(message);
    this.name = "DanmakuNotConfiguredError";
  }
}

/** 管理员在后台关闭了弹幕总开关 */
export class DanmakuDisabledError extends Error {
  constructor(message = "弹幕功能已关闭") {
    super(message);
    this.name = "DanmakuDisabledError";
  }
}

/** 上游弹幕节目失效（danmu_api 重启后 episodeId 漂移等），前端应重新匹配一次 */
export class DanmakuEpisodeGoneError extends Error {
  constructor(message = "弹幕节目已失效，请重新匹配") {
    super(message);
    this.name = "DanmakuEpisodeGoneError";
  }
}

/** 上游限流（429） */
export class DanmakuRateLimitError extends Error {
  constructor(message = "弹幕源请求过于频繁，请稍后再试") {
    super(message);
    this.name = "DanmakuRateLimitError";
  }
}

/** 弹弹play 返回业务错误或网络错误 */
export class DanmakuUpstreamError extends Error {
  readonly errorCode: number | null;
  readonly status: number | null;
  constructor(
    message: string,
    errorCode: number | null = null,
    status: number | null = null,
  ) {
    super(message);
    this.name = "DanmakuUpstreamError";
    this.errorCode = errorCode;
    this.status = status;
  }
}

export const DANMAKU_EPISODE_EXPIRED = "DANMAKU_EPISODE_EXPIRED";

/**
 * 弹弹play 官方签名：base64(sha256(AppId + Timestamp + Path + AppSecret))，
 * Path 为不含域名与查询参数的接口路径（小写）。
 */
export function buildDanmakuSignature(
  appId: string,
  appSecret: string,
  timestamp: number,
  path: string,
): string {
  const data = `${appId}${timestamp}${path.toLowerCase()}${appSecret}`;
  return createHash("sha256").update(data).digest("base64");
}

export const dandanplayAPI = axios.create({
  timeout: 15000,
  headers: { "User-Agent": "LavaAnimeLib/2.0" },
});

/** 提取接口路径（/api/v2/...）用于签名，保留 /<TOKEN> 前缀不参与签名 */
function signaturePathOf(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const index = pathname.indexOf("/api/v2");
    return index >= 0 ? pathname.slice(index) : pathname;
  } catch {
    const raw = url.split("?")[0];
    const index = raw.indexOf("/api/v2");
    return index >= 0 ? raw.slice(index) : raw;
  }
}

dandanplayAPI.interceptors.request.use((request) => {
  const current = credentials;
  if (!current) throw new DanmakuNotConfiguredError();

  const rawUrl = request.url ?? "";
  const absoluteUrl = /^https?:\/\//i.test(rawUrl)
    ? rawUrl
    : joinUpstreamUrl(current.baseUrl, rawUrl);
  request.baseURL = undefined;
  request.url = absoluteUrl;

  if (current.signMode) {
    const timestamp = Math.floor(Date.now() / 1000);
    request.headers.set(
      "X-Signature",
      buildDanmakuSignature(
        current.appId,
        current.appSecret,
        timestamp,
        signaturePathOf(absoluteUrl),
      ),
    );
    request.headers.set("X-AppId", current.appId);
    request.headers.set("X-Timestamp", String(timestamp));
  } else {
    request.headers.delete("X-Signature");
    request.headers.delete("X-AppId");
    request.headers.delete("X-Timestamp");
  }
  return request;
});

interface DanmakuEnvelope {
  success?: boolean;
  errorCode?: number;
  errorMessage?: string;
}

function isEnvelopeFailure(body: DanmakuEnvelope | null | undefined): boolean {
  if (!body || typeof body !== "object") return false;
  if (body.success === false) return true;
  return (
    body.success === undefined &&
    typeof body.errorCode === "number" &&
    body.errorCode !== 0 &&
    typeof body.errorMessage === "string"
  );
}

function ensureSuccess(
  body: DanmakuEnvelope | null | undefined,
  label: string,
  status: number | null = null,
): void {
  if (isEnvelopeFailure(body)) {
    throw new DanmakuUpstreamError(
      `${label}失败：${body?.errorMessage || "上游返回错误"}`,
      body?.errorCode ?? null,
      status,
    );
  }
}

function parseJsonObject<T>(data: unknown, label: string): T {
  let parsed: unknown = data;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw new DanmakuUpstreamError(
        `${label}失败：上游返回的不是 JSON（请检查 baseUrl 是否填写正确）`,
      );
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new DanmakuUpstreamError(
      `${label}失败：上游返回的不是弹弹play 兼容接口（请检查 baseUrl）`,
    );
  }
  return parsed as T;
}

function upstreamErrorCode(data: unknown): number | null {
  if (data && typeof data === "object" && "errorCode" in data) {
    const code = Number((data as { errorCode?: unknown }).errorCode);
    return Number.isFinite(code) ? code : null;
  }
  return null;
}

function mapUpstreamError(error: unknown, label: string): Error {
  if (
    error instanceof DanmakuNotConfiguredError ||
    error instanceof DanmakuDisabledError ||
    error instanceof DanmakuEpisodeGoneError ||
    error instanceof DanmakuRateLimitError ||
    error instanceof DanmakuUpstreamError
  ) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? null;
    const data = error.response?.data;
    const message =
      data && typeof data === "object"
        ? ((data as DanmakuEnvelope).errorMessage ??
          (data as { message?: string }).message)
        : null;
    if (status === 401 || status === 403) {
      return new DanmakuUpstreamError(
        `${label}鉴权失败（HTTP ${status}）：${
          credentials?.signMode
            ? "请检查 AppId / AppSecret 或上游签名校验"
            : "请检查 baseUrl 是否带正确的 /<TOKEN> 路径前缀"
        }${message ? `；${message}` : ""}`,
        upstreamErrorCode(data),
        status,
      );
    }
    if (status === 429) {
      return new DanmakuRateLimitError();
    }
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new DanmakuUpstreamError(
        `${label}超时，请检查弹幕源响应速度`,
        null,
        status,
      );
    }
    if (error.code === "ERR_NETWORK") {
      return new DanmakuUpstreamError(
        `${label}失败：无法连接弹幕源（${error.message}）`,
        null,
        status,
      );
    }
    if (status != null) {
      return new DanmakuUpstreamError(
        `${label}失败（HTTP ${status}）${message ? `：${message}` : ""}`,
        upstreamErrorCode(data),
        status,
      );
    }
    return new DanmakuUpstreamError(`${label}失败：${error.message}`, null, status);
  }
  return error instanceof Error ? error : new Error(String(error));
}

export interface DdpEpisode {
  episodeId: string;
  episodeTitle: string;
  episodeNumber: string;
  airDate?: string | null;
  url?: string | null;
}

export interface DdpSearchAnime {
  animeId: string;
  animeTitle: string;
  type?: string | null;
  typeDescription?: string | null;
  imageUrl?: string | null;
  startDate?: string | null;
  episodeCount?: number | null;
  source?: string | null;
  aliases?: string[];
  bangumiId?: string | null;
}

export interface DdpMatchItem {
  episodeId: string;
  animeId: string;
  animeTitle: string;
  episodeTitle: string;
  type?: string | null;
  typeDescription?: string | null;
  imageUrl?: string | null;
  url?: string | null;
  shift?: number | null;
}

export interface DdpMatchResult {
  isMatched: boolean;
  matches: DdpMatchItem[];
}

export interface DdpBangumiDetail {
  animeId: string;
  animeTitle: string;
  imageUrl?: string | null;
  bangumiUrl?: string | null;
  bangumiId?: string | null;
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
  airDate?: string | null;
  url?: string | null;
}

function normalizeEpisode(raw: RawDdpEpisode): DdpEpisode {
  return {
    episodeId: String(raw.episodeId ?? ""),
    episodeTitle: raw.episodeTitle ?? "",
    episodeNumber: String(raw.episodeNumber ?? ""),
    airDate: raw.airDate ?? null,
    url: raw.url ?? null,
  };
}

function toOptionalString(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function toOptionalNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function normalizeAliases(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") {
          const name = (item as { name?: unknown }).name ??
            (item as { title?: unknown }).title;
          return typeof name === "string" ? name.trim() : "";
        }
        return "";
      })
      .filter(Boolean);
  }
  if (typeof raw === "string" && raw.trim()) {
    return raw
      .split(/[、,，/]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

async function requestUpstream<T>(
  config: AxiosRequestConfig,
  label: string,
): Promise<{ body: T; status: number }> {
  try {
    const response = await dandanplayAPI.request(rawConfig(config));
    const body = parseJsonObject<T>(response.data, label);
    ensureSuccess(body as DanmakuEnvelope, label, response.status);
    return { body, status: response.status };
  } catch (error) {
    throw mapUpstreamError(error, label);
  }
}

function rawConfig(config: AxiosRequestConfig): AxiosRequestConfig {
  return config;
}

/**
 * 标题搜索番剧（/api/v2/search/anime）。
 * 自建 danmu_api 支持 season/episode 过滤参数；官方模式调用方不传。
 */
export async function searchDandanplayAnime(
  keyword: string,
  options: { season?: number; episode?: number; timeoutMs?: number } = {},
): Promise<DdpSearchAnime[]> {
  const params: Record<string, string | number> = { keyword };
  if (options.season != null && Number.isFinite(options.season)) {
    params.season = options.season;
  }
  if (options.episode != null && Number.isFinite(options.episode)) {
    params.episode = options.episode;
  }
  const { body } = await requestUpstream<DanmakuEnvelope & {
    animes?: Array<Record<string, unknown>>;
  }>(
    {
      method: "GET",
      url: "/api/v2/search/anime",
      params,
      timeout: options.timeoutMs ?? 25000,
    },
    "搜索弹幕库",
  );
  const animes = Array.isArray(body.animes) ? body.animes : [];
  return animes
    .map((raw) => ({
      animeId: String(raw.animeId ?? ""),
      animeTitle: typeof raw.animeTitle === "string" ? raw.animeTitle : "",
      type: toOptionalString(raw.type),
      typeDescription: toOptionalString(raw.typeDescription),
      imageUrl: toOptionalString(raw.imageUrl),
      startDate: toOptionalString(raw.startDate),
      episodeCount: toOptionalNumber(raw.episodeCount),
      source: toOptionalString(raw.source),
      aliases: normalizeAliases(raw.aliases),
      bangumiId: toOptionalString(raw.bangumiId),
    }))
    .filter((anime) => anime.animeId !== "");
}

/**
 * 文件名自动匹配（/api/v2/match）。自建 danmu_api 与官方均支持。
 */
export async function matchDandanplayFile(
  fileName: string,
  timeoutMs = 30000,
): Promise<DdpMatchResult> {
  const { body } = await requestUpstream<DanmakuEnvelope & {
    isMatched?: boolean;
    matches?: Array<Record<string, unknown>>;
  }>(
    {
      method: "POST",
      url: "/api/v2/match",
      data: { fileName },
      timeout: timeoutMs,
    },
    "匹配弹幕库",
  );
  const matches = Array.isArray(body.matches) ? body.matches : [];
  return {
    isMatched: body.isMatched === true,
    matches: matches
      .map((raw) => ({
        episodeId: String(raw.episodeId ?? ""),
        animeId: String(raw.animeId ?? ""),
        animeTitle: typeof raw.animeTitle === "string" ? raw.animeTitle : "",
        episodeTitle: typeof raw.episodeTitle === "string" ? raw.episodeTitle : "",
        type: toOptionalString(raw.type),
        typeDescription: toOptionalString(raw.typeDescription),
        imageUrl: toOptionalString(raw.imageUrl),
        url: toOptionalString(raw.url),
        shift: toOptionalNumber(raw.shift),
      }))
      .filter((item) => item.animeId !== "" && item.episodeId !== ""),
  };
}

/** 番剧详情（含 bangumiUrl 与剧集列表）；HTTP 404 返回 null */
export async function getDandanplayBangumi(
  animeId: string,
  timeoutMs = 15000,
): Promise<DdpBangumiDetail | null> {
  try {
    const { body } = await requestUpstream<DanmakuEnvelope & {
      bangumi?: Record<string, unknown> | null;
    }>(
      {
        method: "GET",
        url: `/api/v2/bangumi/${encodeURIComponent(animeId)}`,
        timeout: timeoutMs,
      },
      "获取弹幕库信息",
    );
    const bangumi = body.bangumi;
    if (!bangumi) return null;
    return {
      animeId: String(bangumi.animeId ?? animeId),
      animeTitle:
        typeof bangumi.animeTitle === "string" ? bangumi.animeTitle : "",
      imageUrl: toOptionalString(bangumi.imageUrl),
      bangumiUrl: toOptionalString(bangumi.bangumiUrl),
      bangumiId: toOptionalString(bangumi.bangumiId),
      onlineDatabases: Array.isArray(bangumi.onlineDatabases)
        ? (bangumi.onlineDatabases as Array<{ name?: string; url?: string }>)
        : null,
      isOnAir: typeof bangumi.isOnAir === "boolean" ? bangumi.isOnAir : undefined,
      episodes: Array.isArray(bangumi.episodes)
        ? (bangumi.episodes as RawDdpEpisode[]).map(normalizeEpisode)
        : [],
    };
  } catch (error) {
    if (error instanceof DanmakuUpstreamError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * 拉取弹幕（/api/v2/comment/<episodeId>）。
 * HTTP 404（含 danmu_api 重启后 episodeId 漂移）抛 DanmakuEpisodeGoneError；429 抛限流错误。
 */
export async function getDandanplayComments(
  episodeId: string,
  chConvert: 0 | 1 | 2 = 0,
  timeoutMs = 25000,
): Promise<DdpComment[]> {
  try {
    const { body } = await requestUpstream<DanmakuEnvelope & {
      count?: number;
      comments?: Array<{ cid?: number | string; p?: string; m?: string }>;
    }>(
      {
        method: "GET",
        url: `/api/v2/comment/${encodeURIComponent(episodeId)}`,
        params: { withRelated: true, chConvert },
        timeout: timeoutMs,
      },
      "获取弹幕",
    );
    return Array.isArray(body.comments)
      ? (body.comments as DdpComment[])
      : [];
  } catch (error) {
    if (error instanceof DanmakuUpstreamError && error.status === 404) {
      throw new DanmakuEpisodeGoneError();
    }
    throw error;
  }
}

export interface DanmakuProbeInput {
  baseUrl: string;
  appId: string;
  appSecret: string;
}

export interface DanmakuProbeResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  upstreamMode?: "official" | "self_hosted";
}

/**
 * 连接探针：使用毫秒级空关键词 GET <baseUrl>/api/v2/search/anime?keyword= 验证弹幕源。
 * 支持传入尚未保存的表单覆盖值（不读写模块级 credentials）。
 * 必须校验 Array.isArray(body.animes) 以防返回 HTML 200 的代理/错误页面被误判为成功。
 */
export async function probeDandanplayConnection(
  input: DanmakuProbeInput,
  options: { timeoutMs?: number } = {},
): Promise<DanmakuProbeResult> {
  let baseUrl: string;
  try {
    baseUrl = normalizeBaseUrl(input.baseUrl);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      latencyMs: 0,
    };
  }
  const upstreamMode: "official" | "self_hosted" = isOfficialDandanplayHost(
    baseUrl,
  )
    ? "official"
    : "self_hosted";
  const appId = typeof input.appId === "string" ? input.appId.trim() : "";
  const appSecret =
    typeof input.appSecret === "string" ? input.appSecret.trim() : "";
  const signMode = appId !== "" && appSecret !== "";
  const timeoutMs = options.timeoutMs ?? 8000;

  if (upstreamMode === "official" && !signMode) {
    return {
      ok: false,
      message: "官方弹弹play 需要同时填写 AppId 与 AppSecret",
      latencyMs: 0,
      upstreamMode,
    };
  }

  const url = joinUpstreamUrl(baseUrl, "/api/v2/search/anime");
  const headers: Record<string, string> = {
    "User-Agent": "LavaAnimeLib/2.0",
  };
  if (signMode) {
    const timestamp = Math.floor(Date.now() / 1000);
    headers["X-Signature"] = buildDanmakuSignature(
      appId,
      appSecret,
      timestamp,
      "/api/v2/search/anime",
    );
    headers["X-AppId"] = appId;
    headers["X-Timestamp"] = String(timestamp);
  }

  const startedAt = Date.now();
  try {
    const response = await axios.get(url, {
      params: { keyword: "" },
      headers,
      timeout: timeoutMs,
      validateStatus: () => true,
    });
    const latencyMs = Date.now() - startedAt;
    const status = response.status;
    let body: unknown = response.data;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        body = null;
      }
    }

    if (status === 401 || status === 403) {
      return {
        ok: false,
        message: signMode
          ? `鉴权失败（HTTP ${status}）：请检查 AppId / AppSecret 是否正确，或上游签名校验是否开启`
          : `鉴权失败（HTTP ${status}）：请检查 baseUrl 是否带正确的 /<TOKEN> 路径前缀（不要带 /api/v2）`,
        latencyMs,
        upstreamMode,
      };
    }
    if (status === 429) {
      return {
        ok: false,
        message: `上游限流（HTTP 429），请稍后再试${upstreamMode === "self_hosted" ? "；自建 danmu_api 默认 1 分钟约 3 次请求，建议调大 RATE_LIMIT_MAX_REQUESTS" : ""}`,
        latencyMs,
        upstreamMode,
      };
    }
    if (status < 200 || status >= 300) {
      const upstreamMessage =
        body && typeof body === "object"
          ? ((body as DanmakuEnvelope).errorMessage ??
            (body as { message?: string }).message)
          : null;
      return {
        ok: false,
        message: `连接失败（HTTP ${status}）${upstreamMessage ? `：${upstreamMessage}` : ""}`,
        latencyMs,
        upstreamMode,
      };
    }

    const envelope =
      body && typeof body === "object" ? (body as DanmakuEnvelope & {
        animes?: unknown;
      }) : null;
    if (!envelope) {
      return {
        ok: false,
        message:
          "上游返回的不是弹弹play 兼容接口（请检查 baseUrl 是否填写正确，或是否漏了 /<TOKEN> 路径前缀）",
        latencyMs,
        upstreamMode,
      };
    }
    if (isEnvelopeFailure(envelope)) {
      return {
        ok: false,
        message: `上游可达但返回业务错误：${envelope.errorMessage ?? "未知错误"}`,
        latencyMs,
        upstreamMode,
      };
    }
    if (!Array.isArray(envelope.animes)) {
      return {
        ok: false,
        message:
          "上游返回缺少 animes 列表（请检查 baseUrl 是否漏了 /<TOKEN> 路径前缀，或填成了网页地址）",
        latencyMs,
        upstreamMode,
      };
    }

    const modeLabel =
      upstreamMode === "official"
        ? `官方弹弹play · ${signMode ? "签名" : "免签名"}`
        : `自建 danmu_api · ${signMode ? "签名" : "免签名"}`;
    return {
      ok: true,
      message: `连接正常（${modeLabel}）· 用时 ${latencyMs}ms`,
      latencyMs,
      upstreamMode,
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    if (axios.isAxiosError(error)) {
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
        return {
          ok: false,
          message: `连接超时（${Math.round(timeoutMs / 1000)} 秒），请检查上游地址、网络或反向代理`,
          latencyMs,
          upstreamMode,
        };
      }
      if (error.code === "ERR_NETWORK") {
        return {
          ok: false,
          message: `网络错误：无法连接上游（${error.message}）`,
          latencyMs,
          upstreamMode,
        };
      }
      return {
        ok: false,
        message: `连接失败：${error.message}`,
        latencyMs,
        upstreamMode,
      };
    }
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      latencyMs,
      upstreamMode,
    };
  }
}
