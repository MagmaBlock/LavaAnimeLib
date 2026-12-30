import axios from "axios";
import {
  DanmakuUpstreamError,
  DEFAULT_DANDANPLAY_HOST,
  searchDandanplayEpisodes,
  setDandanplayCredentials,
} from "../../../common/api-clients/dandanplay.js";
import {
  getSiteSetting,
  setSiteSetting,
} from "../site/setting.js";

/** settings 表中的键名 */
export const DANMAKU_SETTINGS_KEY = "danmaku";

export interface DanmakuSettings {
  host: string;
  appId: string;
  appSecret: string;
}

export interface DanmakuSettingsView extends DanmakuSettings {
  /** AppId 与 AppSecret 均已填写 */
  configured: boolean;
}

/** 运行时读取站点设置的缓存时长；后台保存时立即失效 */
const SETTINGS_CACHE_TTL = 60 * 1000;
/** 凭证联通性测试用的关键词 */
const TEST_KEYWORD = "动画";

let cached: { settings: DanmakuSettings; loadedAt: number } | null = null;

function normalizeSettings(raw: unknown): DanmakuSettings {
  const input = raw && typeof raw === "object" ? (raw as Partial<DanmakuSettings>) : {};
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    host: text(input.host) || DEFAULT_DANDANPLAY_HOST,
    appId: text(input.appId),
    appSecret: text(input.appSecret),
  };
}

function toView(settings: DanmakuSettings): DanmakuSettingsView {
  return {
    ...settings,
    configured: settings.appId !== "" && settings.appSecret !== "",
  };
}

function pushToClient(settings: DanmakuSettings): DanmakuSettings {
  setDandanplayCredentials(toView(settings).configured ? settings : null);
  return settings;
}

/**
 * 读取站点设置并注入到 API 客户端。
 * 命中内存缓存时零 DB 开销；未配置时客户端会以 DanmakuNotConfiguredError 拒绝请求。
 */
export async function refreshDanmakuSettings(force = false): Promise<DanmakuSettings> {
  if (!force && cached && Date.now() - cached.loadedAt < SETTINGS_CACHE_TTL) {
    return cached.settings;
  }
  const settings = normalizeSettings(await getSiteSetting(DANMAKU_SETTINGS_KEY));
  cached = { settings, loadedAt: Date.now() };
  return pushToClient(settings);
}

/** 后台读取：绕过缓存，保证管理员看到最新值 */
export async function getDanmakuSettingsView(): Promise<DanmakuSettingsView> {
  const settings = normalizeSettings(await getSiteSetting(DANMAKU_SETTINGS_KEY));
  return toView(settings);
}

/** 后台保存：写入 settings 表并立即生效 */
export async function updateDanmakuSettings(
  input: Partial<DanmakuSettings>
): Promise<DanmakuSettingsView> {
  const current = await getDanmakuSettingsView();
  const next = normalizeSettings({ ...current, ...input });
  await setSiteSetting(DANMAKU_SETTINGS_KEY, next);
  cached = { settings: next, loadedAt: Date.now() };
  pushToClient(next);

  return toView(next);
}

export interface DanmakuSettingsTestResult {
  ok: boolean;
  message: string;
}

function describeUpstreamFailure(error: unknown): string {
  if (error instanceof DanmakuUpstreamError) {
    if (error.errorCode === 3) return "AppId 无效或应用未通过审核";
    return error.message;
  }
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 403) return "AppId / AppSecret 校验失败（签名无效）";
    if (error.response?.status === 401) return "缺少凭证或凭证已失效";
    return error.code === "ECONNABORTED" ? "连接超时" : `网络错误: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** 用一次搜索请求验证凭证是否可用（搜索接口必须携带应用签名） */
export async function testDanmakuSettings(): Promise<DanmakuSettingsTestResult> {
  const settings = await refreshDanmakuSettings(true);
  if (!toView(settings).configured) {
    return { ok: false, message: "请先填写 AppId 与 AppSecret" };
  }

  try {
    await searchDandanplayEpisodes(TEST_KEYWORD);
    return { ok: true, message: "连接正常，应用凭证可用" };
  } catch (error) {
    return { ok: false, message: describeUpstreamFailure(error) };
  }
}
