import { randomBytes } from "node:crypto";
import {
  DEFAULT_DANMAKU_ALLOWED_SOURCES,
  normalizeDanmakuAllowedSources,
} from "@lavaanime/shared";
import type {
  DanmakuSettingsInput,
  DanmakuSettingsView,
  DanmakuTestResult,
} from "@lavaanime/shared";
import cache from "../../../common/cache.js";
import {
  probeDandanplayConnection,
  setDandanplayCredentials,
  type DandanplayCredentials,
} from "../../../common/api-clients/dandanplay.js";
import {
  DanmakuBaseUrlError,
  DEFAULT_DANDANPLAY_BASE_URL,
  isOfficialDandanplayHost,
  normalizeBaseUrl,
  tryNormalizeBaseUrl,
} from "../../../common/tools/danmaku.js";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";

/** settings 表中存弹幕源配置的 key（新） */
export const DANMAKU_SETTINGS_KEY = "danmakuSettings";
/** 兼容旧 key（只读兜底） */
export const LEGACY_DANMAKU_SETTINGS_KEY = "danmaku";

/** 后台保存的完整持久化形态（含密钥，永不整体下发） */
export interface StoredDanmakuSettings {
  enabled: boolean;
  baseUrl: string;
  appId: string;
  appSecret: string;
  chConvert: 0 | 1 | 2;
  cacheTtlMinutes: number;
  /** 自建 danmu_api 渠道白名单；空数组表示全部允许 */
  allowedSources: string[];
  /** 服务端内部随机密钥，用于无状态弹幕凭证；永不下发 */
  tokenSecret: string;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
}

export const DEFAULT_DANMAKU_SETTINGS: StoredDanmakuSettings = {
  enabled: true,
  baseUrl: DEFAULT_DANDANPLAY_BASE_URL,
  appId: "",
  appSecret: "",
  chConvert: 0,
  cacheTtlMinutes: 30,
  allowedSources: [...DEFAULT_DANMAKU_ALLOWED_SOURCES],
  tokenSecret: "",
  lastTestAt: null,
  lastTestOk: null,
  lastTestMessage: null,
};

export const DANMAKU_CACHE_TTL_MIN_MINUTES = 5;
export const DANMAKU_CACHE_TTL_MAX_MINUTES = 1440;

/** 运行时读取站点设置的缓存时长；后台保存时立即失效 */
const SETTINGS_CACHE_TTL = 60 * 1000;

let cached: { settings: StoredDanmakuSettings; loadedAt: number } | null = null;

function readString(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function clampTtl(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_DANMAKU_SETTINGS.cacheTtlMinutes;
  const rounded = Math.round(numeric);
  return Math.min(
    DANMAKU_CACHE_TTL_MAX_MINUTES,
    Math.max(DANMAKU_CACHE_TTL_MIN_MINUTES, rounded),
  );
}

function normalizeChConvert(value: unknown): 0 | 1 | 2 {
  const numeric = Number(value);
  return numeric === 1 || numeric === 2 ? numeric : 0;
}

/**
 * 容错归一化：兼容新结构、旧结构 `{appId, appSecret, baseUrl}` 与更早的 `{host, appId, appSecret}`；
 * 任何坏字段逐项回退默认值，不让后台或播放接口 500。
 */
export function normalizeSettings(raw: unknown): StoredDanmakuSettings {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawBaseUrl =
    typeof input.baseUrl === "string" && input.baseUrl.trim() !== ""
      ? input.baseUrl
      : typeof input.host === "string" && input.host.trim() !== ""
        ? input.host
        : "";

  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : true,
    baseUrl: tryNormalizeBaseUrl(rawBaseUrl),
    appId: readString(input.appId, 128),
    appSecret:
      typeof input.appSecret === "string"
        ? input.appSecret.trim().slice(0, 256)
        : "",
    chConvert: normalizeChConvert(input.chConvert),
    cacheTtlMinutes: clampTtl(input.cacheTtlMinutes),
    allowedSources: normalizeDanmakuAllowedSources(input.allowedSources),
    tokenSecret: readString(input.tokenSecret, 256),
    lastTestAt:
      typeof input.lastTestAt === "string" && input.lastTestAt
        ? input.lastTestAt
        : null,
    lastTestOk: typeof input.lastTestOk === "boolean" ? input.lastTestOk : null,
    lastTestMessage:
      typeof input.lastTestMessage === "string"
        ? input.lastTestMessage.slice(0, 300)
        : null,
  };
}

function generateTokenSecret(): string {
  return randomBytes(32).toString("hex");
}

/** 是否具备调用上游的配置：官方 host 必须同时有 appId + appSecret；自建 host 免签名可用 */
export function isDanmakuConfigured(settings: StoredDanmakuSettings): boolean {
  const hasSignature = settings.appId !== "" && settings.appSecret !== "";
  if (isOfficialDandanplayHost(settings.baseUrl)) return hasSignature;
  return settings.baseUrl !== "";
}

export type DanmakuUpstreamMode = "official" | "self_hosted";

export function getDanmakuUpstreamMode(
  settings: StoredDanmakuSettings,
): DanmakuUpstreamMode {
  return isOfficialDandanplayHost(settings.baseUrl) ? "official" : "self_hosted";
}

export function toAdminDanmakuSettings(
  settings: StoredDanmakuSettings,
): DanmakuSettingsView {
  const hasSignature = settings.appId !== "" && settings.appSecret !== "";
  return {
    enabled: settings.enabled,
    baseUrl: settings.baseUrl,
    appId: settings.appId,
    hasAppSecret: settings.appSecret !== "",
    chConvert: settings.chConvert,
    cacheTtlMinutes: settings.cacheTtlMinutes,
    allowedSources: [...settings.allowedSources],
    configured: isDanmakuConfigured(settings),
    upstreamMode: getDanmakuUpstreamMode(settings),
    authMode: hasSignature ? "signature" : "none",
    lastTestAt: settings.lastTestAt,
    lastTestOk: settings.lastTestOk,
    lastTestMessage: settings.lastTestMessage,
  };
}

function toRuntimeCredentials(
  settings: StoredDanmakuSettings,
): DandanplayCredentials {
  return {
    baseUrl: settings.baseUrl,
    appId: settings.appId,
    appSecret: settings.appSecret,
    signMode: settings.appId !== "" && settings.appSecret !== "",
    tokenSecret: settings.tokenSecret,
  };
}

function pushToClient(settings: StoredDanmakuSettings): StoredDanmakuSettings {
  setDandanplayCredentials(
    isDanmakuConfigured(settings) ? toRuntimeCredentials(settings) : null,
  );
  return settings;
}

async function readStoredSettings(): Promise<StoredDanmakuSettings> {
  let raw = await getSiteSetting(DANMAKU_SETTINGS_KEY);
  if (raw == null) {
    raw = await getSiteSetting(LEGACY_DANMAKU_SETTINGS_KEY);
  }
  return normalizeSettings(raw);
}

/** 确保 tokenSecret 存在；缺失时生成并返回需要落库的新对象 */
function ensureTokenSecret(settings: StoredDanmakuSettings): {
  settings: StoredDanmakuSettings;
  generated: boolean;
} {
  if (settings.tokenSecret) return { settings, generated: false };
  return {
    settings: { ...settings, tokenSecret: generateTokenSecret() },
    generated: true,
  };
}

/** 后台保存设置时清空所有弹幕业务缓存（map/search/detail/comment） */
export function clearDanmakuBusinessCache(): void {
  cache.dandanplay = {};
}

/**
 * 读取站点设置并注入到 API 客户端。
 * 命中内存缓存时零 DB 开销；tokenSecret 缺失时自动生成并持久化一次。
 */
export async function refreshDanmakuSettings(
  force = false,
): Promise<StoredDanmakuSettings> {
  if (!force && cached && Date.now() - cached.loadedAt < SETTINGS_CACHE_TTL) {
    return cached.settings;
  }

  let settings = await readStoredSettings();
  const ensured = ensureTokenSecret(settings);
  settings = ensured.settings;
  if (ensured.generated) {
    await setSiteSetting(DANMAKU_SETTINGS_KEY, settings);
  }
  cached = { settings, loadedAt: Date.now() };
  return pushToClient(settings);
}

/** 后台读取：绕过缓存，保证管理员看到最新值（永不返回 appSecret / tokenSecret 明文） */
export async function getDanmakuSettingsView(): Promise<DanmakuSettingsView> {
  const settings = await readStoredSettings();
  return toAdminDanmakuSettings(settings);
}

/** 后台保存：写入 settings 表并立即生效、清空业务缓存 */
export async function updateDanmakuSettings(
  input: DanmakuSettingsInput,
): Promise<DanmakuSettingsView> {
  const current = await readStoredSettings();
  const next: StoredDanmakuSettings = { ...current };

  if (typeof input.enabled === "boolean") next.enabled = input.enabled;
  if (typeof input.baseUrl === "string") {
    // 严格校验（抛 DanmakuBaseUrlError，由控制器转成 400）
    next.baseUrl = normalizeBaseUrl(input.baseUrl);
  }
  if (typeof input.appId === "string") {
    next.appId = input.appId.trim().slice(0, 128);
  }
  if (input.clearAppSecret === true) {
    next.appSecret = "";
  } else if (typeof input.appSecret === "string" && input.appSecret.trim() !== "") {
    next.appSecret = input.appSecret.trim().slice(0, 256);
  }
  if (input.chConvert === 0 || input.chConvert === 1 || input.chConvert === 2) {
    next.chConvert = input.chConvert;
  }
  if (input.cacheTtlMinutes !== undefined) {
    next.cacheTtlMinutes = clampTtl(input.cacheTtlMinutes);
  }
  if (Array.isArray(input.allowedSources)) {
    next.allowedSources = normalizeDanmakuAllowedSources(input.allowedSources);
  }

  const ensured = ensureTokenSecret(next);
  await setSiteSetting(DANMAKU_SETTINGS_KEY, ensured.settings);
  cached = { settings: ensured.settings, loadedAt: Date.now() };
  clearDanmakuBusinessCache();
  pushToClient(ensured.settings);

  return toAdminDanmakuSettings(ensured.settings);
}

function hasConnectionOverrides(input: DanmakuSettingsInput | undefined): boolean {
  if (!input || typeof input !== "object") return false;
  return (
    input.baseUrl !== undefined ||
    input.appId !== undefined ||
    input.appSecret !== undefined ||
    input.clearAppSecret !== undefined
  );
}

/**
 * 测试连接：
 * - 传入未保存表单覆盖值（baseUrl/appId/appSecret/clearAppSecret）时按覆盖值探测，不落库 lastTest；
 * - 空 body（无覆盖）时测已保存配置，并把 lastTestAt/lastTestOk/lastTestMessage 写回 settings。
 */
export async function testDanmakuSettings(
  input?: DanmakuSettingsInput,
): Promise<DanmakuTestResult> {
  const current = await readStoredSettings();
  const overrides = hasConnectionOverrides(input);

  let baseUrl = current.baseUrl;
  if (typeof input?.baseUrl === "string") {
    try {
      baseUrl = normalizeBaseUrl(input.baseUrl);
    } catch (error) {
      if (error instanceof DanmakuBaseUrlError) {
        return { ok: false, message: error.message, latencyMs: 0 };
      }
      throw error;
    }
  }
  const appId =
    typeof input?.appId === "string" ? input.appId.trim().slice(0, 128) : current.appId;
  let appSecret = current.appSecret;
  if (input?.clearAppSecret === true) {
    appSecret = "";
  } else if (
    typeof input?.appSecret === "string" &&
    input.appSecret.trim() !== ""
  ) {
    appSecret = input.appSecret.trim().slice(0, 256);
  }

  const result = await probeDandanplayConnection({ baseUrl, appId, appSecret });

  if (overrides) {
    return result;
  }

  const lastTestAt = new Date().toISOString();
  const ensured = ensureTokenSecret(current);
  const saved: StoredDanmakuSettings = {
    ...ensured.settings,
    lastTestAt,
    lastTestOk: result.ok,
    lastTestMessage: result.message.slice(0, 300),
  };
  await setSiteSetting(DANMAKU_SETTINGS_KEY, saved);
  cached = { settings: saved, loadedAt: Date.now() };
  pushToClient(saved);
  return { ...result, lastTestAt };
}
