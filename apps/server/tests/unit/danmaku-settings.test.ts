import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { inArray } from "drizzle-orm";
import { DEFAULT_DANMAKU_ALLOWED_SOURCES } from "@lavaanime/shared";

const { mockProbe } = vi.hoisted(() => ({
  mockProbe: vi.fn(),
}));

vi.mock("../../common/api-clients/dandanplay.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../common/api-clients/dandanplay.js")
    >();
  return { ...actual, probeDandanplayConnection: mockProbe };
});

import cache from "../../common/cache.js";
import { db } from "../../common/database/connection.js";
import { settings } from "../../common/database/schema/settings.js";
import {
  DanmakuBaseUrlError,
  DEFAULT_DANDANPLAY_BASE_URL,
} from "../../common/tools/danmaku.js";
import {
  getDandanplayCredentials,
  setDandanplayCredentials,
} from "../../common/api-clients/dandanplay.js";
import {
  DANMAKU_SETTINGS_KEY,
  DEFAULT_DANMAKU_SETTINGS,
  LEGACY_DANMAKU_SETTINGS_KEY,
  getDanmakuSettingsView,
  getDanmakuUpstreamMode,
  isDanmakuConfigured,
  normalizeSettings,
  refreshDanmakuSettings,
  testDanmakuSettings,
  updateDanmakuSettings,
} from "../../services/v2/anime/danmaku-settings.js";
import {
  getSiteSetting,
  setSiteSetting,
} from "../../services/v2/site/setting.js";

async function clearSettingsRows(): Promise<void> {
  await db
    .delete(settings)
    .where(
      inArray(settings.key, [DANMAKU_SETTINGS_KEY, LEGACY_DANMAKU_SETTINGS_KEY]),
    );
}

async function resetDefaultSettings(): Promise<void> {
  await clearSettingsRows();
  cache.dandanplay = {};
  await refreshDanmakuSettings(true);
}

beforeEach(async () => {
  mockProbe.mockReset();
  mockProbe.mockResolvedValue({
    ok: true,
    message: "连接正常",
    latencyMs: 12,
    upstreamMode: "self_hosted",
  });
  setDandanplayCredentials(null);
  await resetDefaultSettings();
});

afterAll(async () => {
  await clearSettingsRows();
  setDandanplayCredentials(null);
  cache.dandanplay = {};
});

describe("normalizeSettings", () => {
  it("空值回退完整默认配置", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_DANMAKU_SETTINGS);
    expect(DEFAULT_DANMAKU_SETTINGS).toMatchObject({
      enabled: true,
      baseUrl: DEFAULT_DANDANPLAY_BASE_URL,
      appId: "",
      appSecret: "",
      chConvert: 0,
      cacheTtlMinutes: 30,
      tokenSecret: "",
      lastTestAt: null,
      lastTestOk: null,
      lastTestMessage: null,
    });
  });

  it("兼容旧精简形态 {appId, appSecret, baseUrl} 与更早的 {host}", () => {
    expect(
      normalizeSettings({
        appId: " old-app ",
        appSecret: " old-secret ",
        baseUrl: "http://127.0.0.1:9321/my-token/",
      }),
    ).toMatchObject({
      enabled: true,
      appId: "old-app",
      appSecret: "old-secret",
      baseUrl: "http://127.0.0.1:9321/my-token",
      chConvert: 0,
      cacheTtlMinutes: 30,
    });
    expect(
      normalizeSettings({
        host: "http://127.0.0.1:9321/legacy-host/api/v2",
        appId: "h",
        appSecret: "s",
      }),
    ).toMatchObject({
      baseUrl: "http://127.0.0.1:9321/legacy-host",
      appId: "h",
      appSecret: "s",
    });
  });

  it("脏字段逐项回退默认值，不把非法布尔当成 false", () => {
    const settings = normalizeSettings({
      enabled: "no",
      baseUrl: "ftp://bad-host",
      appId: 123,
      appSecret: null,
      chConvert: 9,
      cacheTtlMinutes: "abc",
      tokenSecret: 123,
      lastTestAt: "",
      lastTestOk: "yes",
      lastTestMessage: 42,
    });
    expect(settings).toEqual(DEFAULT_DANMAKU_SETTINGS);
  });

  it("allowedSources 缺失回退默认 7 个推荐源，显式空数组保留为全部允许，别名归一", () => {
    expect(normalizeSettings(null).allowedSources).toEqual([
      ...DEFAULT_DANMAKU_ALLOWED_SOURCES,
    ]);
    expect(normalizeSettings({}).allowedSources).toEqual([
      ...DEFAULT_DANMAKU_ALLOWED_SOURCES,
    ]);
    expect(normalizeSettings({ allowedSources: null }).allowedSources).toEqual([
      ...DEFAULT_DANMAKU_ALLOWED_SOURCES,
    ]);
    expect(normalizeSettings({ allowedSources: [] }).allowedSources).toEqual([]);
    expect(
      normalizeSettings({
        allowedSources: [
          "bilibili1",
          "gamer",
          "dandanplay",
          "qq",
          "qiyi",
          "bilibili",
        ],
      }).allowedSources,
    ).toEqual(["bilibili", "bahamut", "dandan", "tencent", "iqiyi"]);
  });

  it("ttl 夹在 5–1440，chConvert 仅 0/1/2，enabled=false 保留", () => {
    expect(normalizeSettings({ cacheTtlMinutes: 1, chConvert: 2, enabled: false })).toMatchObject({
      cacheTtlMinutes: 5,
      chConvert: 2,
      enabled: false,
    });
    expect(normalizeSettings({ cacheTtlMinutes: 99999, chConvert: 1 })).toMatchObject({
      cacheTtlMinutes: 1440,
      chConvert: 1,
    });
    expect(normalizeSettings({ cacheTtlMinutes: 12.6 })).toMatchObject({
      cacheTtlMinutes: 13,
    });
    expect(normalizeSettings({ chConvert: "2" }).chConvert).toBe(2);
  });
});

describe("配置判定", () => {
  it("官方 host 必须同时有 appId + appSecret；非官方 host 免签名即可用", () => {
    expect(isDanmakuConfigured(DEFAULT_DANMAKU_SETTINGS)).toBe(false);
    expect(
      isDanmakuConfigured({
        ...DEFAULT_DANMAKU_SETTINGS,
        appId: "only-id",
      }),
    ).toBe(false);
    expect(
      isDanmakuConfigured({
        ...DEFAULT_DANMAKU_SETTINGS,
        appSecret: "only-secret",
      }),
    ).toBe(false);
    expect(
      isDanmakuConfigured({
        ...DEFAULT_DANMAKU_SETTINGS,
        appId: "app",
        appSecret: "secret",
      }),
    ).toBe(true);

    const selfHosted = {
      ...DEFAULT_DANMAKU_SETTINGS,
      baseUrl: "http://127.0.0.1:9321/my-token",
    };
    expect(isDanmakuConfigured(selfHosted)).toBe(true);
    expect(getDanmakuUpstreamMode(selfHosted)).toBe("self_hosted");
    expect(
      getDanmakuUpstreamMode({
        ...DEFAULT_DANMAKU_SETTINGS,
        baseUrl: "https://api.dandanplay.net",
      }),
    ).toBe("official");
  });
});

describe("getDanmakuSettingsView 默认值与旧 key 兜底", () => {
  it("未设置时返回默认值且不写库、不泄露内部密钥", async () => {
    await clearSettingsRows();
    const view = await getDanmakuSettingsView();
    expect(view).toEqual({
      enabled: true,
      baseUrl: DEFAULT_DANDANPLAY_BASE_URL,
      appId: "",
      hasAppSecret: false,
      chConvert: 0,
      cacheTtlMinutes: 30,
      configured: false,
      upstreamMode: "official",
      authMode: "none",
      allowedSources: [...DEFAULT_DANMAKU_ALLOWED_SOURCES],
      lastTestAt: null,
      lastTestOk: null,
      lastTestMessage: null,
    });
    expect("appSecret" in view).toBe(false);
    expect("tokenSecret" in view).toBe(false);
    expect(await getSiteSetting(DANMAKU_SETTINGS_KEY)).toBeNull();
  });

  it("新 key 缺失时只读兜底旧 key `danmaku`", async () => {
    await clearSettingsRows();
    await setSiteSetting(LEGACY_DANMAKU_SETTINGS_KEY, {
      enabled: true,
      baseUrl: "http://127.0.0.1:9321/legacy-token",
      appId: "legacy-app",
      appSecret: "legacy-secret",
    });

    const view = await getDanmakuSettingsView();
    expect(view).toMatchObject({
      enabled: true,
      baseUrl: "http://127.0.0.1:9321/legacy-token",
      appId: "legacy-app",
      hasAppSecret: true,
      configured: true,
      upstreamMode: "self_hosted",
      authMode: "signature",
    });
    expect(JSON.stringify(view)).not.toContain("legacy-secret");
    expect(JSON.stringify(view)).not.toContain("tokenSecret");

    // force refresh 读取旧 key 并补齐内部 tokenSecret，持久化到新 key
    const runtime = await refreshDanmakuSettings(true);
    expect(runtime.tokenSecret).toMatch(/^[0-9a-f]{64}$/);
    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored).toMatchObject({
      baseUrl: "http://127.0.0.1:9321/legacy-token",
      appId: "legacy-app",
      appSecret: "legacy-secret",
      tokenSecret: runtime.tokenSecret,
    });
    expect(getDandanplayCredentials()).toEqual({
      baseUrl: "http://127.0.0.1:9321/legacy-token",
      appId: "legacy-app",
      appSecret: "legacy-secret",
      signMode: true,
      tokenSecret: runtime.tokenSecret,
    });
  });
});

describe("updateDanmakuSettings 保存契约", () => {
  it("首次保存自建地址（免签名）即可用，自动生成 tokenSecret 且永不回传", async () => {
    const view = await updateDanmakuSettings({
      enabled: true,
      baseUrl: "http://127.0.0.1:9321/my-token/api/v2/",
      appId: "",
      clearAppSecret: true,
      chConvert: 0,
      cacheTtlMinutes: 30,
    });

    expect(view).toMatchObject({
      enabled: true,
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "",
      hasAppSecret: false,
      configured: true,
      upstreamMode: "self_hosted",
      authMode: "none",
    });
    expect(JSON.stringify(view)).not.toContain("tokenSecret");

    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(typeof stored.tokenSecret).toBe("string");
    expect((stored.tokenSecret as string).length).toBe(64);
    expect(getDandanplayCredentials()).toEqual({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "",
      appSecret: "",
      signMode: false,
      tokenSecret: stored.tokenSecret,
    });
  });

  it("官方 host 缺任一凭证视为未配置，补全后走签名模式", async () => {
    let view = await updateDanmakuSettings({
      enabled: true,
      baseUrl: "https://api.dandanplay.net",
      appId: "only-app",
      appSecret: "",
      clearAppSecret: true,
    });
    expect(view.configured).toBe(false);
    expect(view.upstreamMode).toBe("official");
    expect(view.hasAppSecret).toBe(false);
    expect(getDandanplayCredentials()).toBeNull();

    view = await updateDanmakuSettings({ appSecret: "official-secret" });
    expect(view.configured).toBe(true);
    expect(view.hasAppSecret).toBe(true);
    expect(view.authMode).toBe("signature");
    expect(JSON.stringify(view)).not.toContain("official-secret");
    expect(getDandanplayCredentials()).toMatchObject({
      baseUrl: "https://api.dandanplay.net",
      appId: "only-app",
      appSecret: "official-secret",
      signMode: true,
    });
  });

  it("appSecret 留空不覆盖，clearAppSecret 才真正清空", async () => {
    await updateDanmakuSettings({
      baseUrl: "https://api.dandanplay.net",
      appId: "app-1",
      appSecret: "keep-secret",
    });
    await updateDanmakuSettings({ appId: "app-2", appSecret: "" });
    let view = await getDanmakuSettingsView();
    expect(view.hasAppSecret).toBe(true);
    expect(view.configured).toBe(true);
    expect(getDandanplayCredentials()?.appSecret).toBe("keep-secret");

    await updateDanmakuSettings({ appSecret: "   " });
    view = await getDanmakuSettingsView();
    expect(view.hasAppSecret).toBe(true);

    await updateDanmakuSettings({ clearAppSecret: true });
    view = await getDanmakuSettingsView();
    expect(view.hasAppSecret).toBe(false);
    expect(view.configured).toBe(false);
    expect(getDandanplayCredentials()).toBeNull();
    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored.appSecret).toBe("");
  });

  it("非法 baseUrl 抛 DanmakuBaseUrlError 且不破坏已保存配置", async () => {
    await updateDanmakuSettings({
      baseUrl: "http://127.0.0.1:9321/my-token",
    });
    await expect(
      updateDanmakuSettings({ baseUrl: "ftp://example.com" }),
    ).rejects.toBeInstanceOf(DanmakuBaseUrlError);
    const view = await getDanmakuSettingsView();
    expect(view.baseUrl).toBe("http://127.0.0.1:9321/my-token");
  });

  it("ttl 夹取到 5–1440，chConvert 保存 0/1/2，tokenSecret 稳定", async () => {
    await updateDanmakuSettings({ baseUrl: "http://127.0.0.1:9321/my-token" });
    const first = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;

    let view = await updateDanmakuSettings({ cacheTtlMinutes: 1, chConvert: 2 });
    expect(view.cacheTtlMinutes).toBe(5);
    expect(view.chConvert).toBe(2);

    view = await updateDanmakuSettings({ cacheTtlMinutes: 99999, chConvert: 1 });
    expect(view.cacheTtlMinutes).toBe(1440);
    expect(view.chConvert).toBe(1);

    const second = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(second.tokenSecret).toBe(first.tokenSecret);
  });

  it("allowedSources 可保存、可置空为全部允许，并保持旧配置兼容", async () => {
    let view = await updateDanmakuSettings({
      allowedSources: ["bilibili1", "dandan", "360", "360"],
    });
    expect(view.allowedSources).toEqual(["bilibili", "dandan", "360"]);
    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored.allowedSources).toEqual(["bilibili", "dandan", "360"]);

    view = await updateDanmakuSettings({ allowedSources: [] });
    expect(view.allowedSources).toEqual([]);
    view = await getDanmakuSettingsView();
    expect(view.allowedSources).toEqual([]);

    // 旧数据缺失 allowedSources 时视图回退默认 7 源
    const legacyStored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    const { allowedSources: _ignored, ...withoutAllowed } = legacyStored;
    await setSiteSetting(DANMAKU_SETTINGS_KEY, withoutAllowed);
    cache.dandanplay = {};
    view = await getDanmakuSettingsView();
    expect(view.allowedSources).toEqual([...DEFAULT_DANMAKU_ALLOWED_SOURCES]);
  });

  it("保存后清空业务缓存并立即刷新内存缓存", async () => {
    cache.dandanplay = { "map:1:1:0": { data: { matched: true } } };
    await updateDanmakuSettings({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "cached-app",
      appSecret: "cached-secret",
    });
    expect(cache.dandanplay).toEqual({});
    expect(getDandanplayCredentials()?.appId).toBe("cached-app");

    // 非强制 refresh 命中内存缓存；force 才重新读库
    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    await setSiteSetting(DANMAKU_SETTINGS_KEY, { ...stored, appId: "db-app" });
    const cachedRuntime = await refreshDanmakuSettings();
    expect(cachedRuntime.appId).toBe("cached-app");
    const freshRuntime = await refreshDanmakuSettings(true);
    expect(freshRuntime.appId).toBe("db-app");
    expect(getDandanplayCredentials()?.appId).toBe("db-app");
  });
});

describe("testDanmakuSettings 连接测试", () => {
  it("传入未保存覆盖值时按表单值探测且不写回 lastTest*", async () => {
    await updateDanmakuSettings({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "saved-app",
      appSecret: "saved-secret",
    });
    mockProbe.mockResolvedValue({
      ok: true,
      message: "连接正常（自建 danmu_api · 签名）· 用时 9ms",
      latencyMs: 9,
      upstreamMode: "self_hosted",
    });

    const result = await testDanmakuSettings({
      baseUrl: "http://127.0.0.1:9322/form-token/",
      appId: "form-app",
      appSecret: "form-secret",
    });

    expect(result).toEqual({
      ok: true,
      message: "连接正常（自建 danmu_api · 签名）· 用时 9ms",
      latencyMs: 9,
      upstreamMode: "self_hosted",
    });
    expect(mockProbe).toHaveBeenCalledWith({
      baseUrl: "http://127.0.0.1:9322/form-token",
      appId: "form-app",
      appSecret: "form-secret",
    });

    const view = await getDanmakuSettingsView();
    expect(view.lastTestAt).toBeNull();
    expect(view.lastTestOk).toBeNull();
    expect(view.lastTestMessage).toBeNull();
    const stored = (await getSiteSetting(DANMAKU_SETTINGS_KEY)) as Record<
      string,
      unknown
    >;
    expect(stored.baseUrl).toBe("http://127.0.0.1:9321/my-token");
    expect(stored.appSecret).toBe("saved-secret");
  });

  it("仅覆盖部分字段时其余沿用已保存配置；clearAppSecret 覆盖生效", async () => {
    await updateDanmakuSettings({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "saved-app",
      appSecret: "saved-secret",
    });

    await testDanmakuSettings({ baseUrl: "http://127.0.0.1:9322/other" });
    expect(mockProbe).toHaveBeenLastCalledWith({
      baseUrl: "http://127.0.0.1:9322/other",
      appId: "saved-app",
      appSecret: "saved-secret",
    });

    await testDanmakuSettings({ clearAppSecret: true });
    expect(mockProbe).toHaveBeenLastCalledWith({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "saved-app",
      appSecret: "",
    });
  });

  it("空 body 测已保存配置并持久化 lastTestAt / lastTestOk / lastTestMessage", async () => {
    await updateDanmakuSettings({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "",
      clearAppSecret: true,
    });
    mockProbe.mockResolvedValue({
      ok: true,
      message: "连接正常（自建 danmu_api · 免签名）· 用时 5ms",
      latencyMs: 5,
      upstreamMode: "self_hosted",
    });

    const result = await testDanmakuSettings();
    expect(result.ok).toBe(true);
    expect(result.lastTestAt).toBeTruthy();
    expect(mockProbe).toHaveBeenCalledWith({
      baseUrl: "http://127.0.0.1:9321/my-token",
      appId: "",
      appSecret: "",
    });

    const view = await getDanmakuSettingsView();
    expect(view.lastTestAt).toBe(result.lastTestAt);
    expect(view.lastTestOk).toBe(true);
    expect(view.lastTestMessage).toContain("连接正常");
    expect(getDandanplayCredentials()?.baseUrl).toBe(
      "http://127.0.0.1:9321/my-token",
    );

    // 失败结果同样写回
    mockProbe.mockResolvedValue({
      ok: false,
      message: "鉴权失败（HTTP 401）：请检查 baseUrl 是否带正确的 /<TOKEN> 路径前缀",
      latencyMs: 3,
      upstreamMode: "self_hosted",
    });
    const failed = await testDanmakuSettings();
    expect(failed.ok).toBe(false);
    const failedView = await getDanmakuSettingsView();
    expect(failedView.lastTestOk).toBe(false);
    expect(failedView.lastTestMessage).toContain("鉴权失败");
    expect(failedView.lastTestAt).toBe(failed.lastTestAt);
  });

  it("覆盖值 baseUrl 非法时返回可读失败且不调用探针、不写库", async () => {
    const result = await testDanmakuSettings({ baseUrl: "ftp://bad" });
    expect(result.ok).toBe(false);
    expect(result.latencyMs).toBe(0);
    expect(result.message).toContain("http / https");
    expect(mockProbe).not.toHaveBeenCalled();
    const view = await getDanmakuSettingsView();
    expect(view.lastTestAt).toBeNull();
  });
});
