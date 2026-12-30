import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockSearch, mockGetSiteSetting } = vi.hoisted(() => ({
  mockSearch: vi.fn(),
  mockGetSiteSetting: vi.fn(),
}));

vi.mock("../../common/api-clients/dandanplay.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../common/api-clients/dandanplay.js")
    >();
  return { ...actual, searchDandanplayEpisodes: mockSearch };
});

vi.mock("../../services/v2/site/setting.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/v2/site/setting.js")>();
  // 默认透传真实读写，仅统计调用次数（缓存断言需要）
  mockGetSiteSetting.mockImplementation((key: string) => actual.getSiteSetting(key));
  return { ...actual, getSiteSetting: mockGetSiteSetting };
});

import {
  DEFAULT_DANDANPLAY_HOST,
  DanmakuUpstreamError,
  getDandanplayCredentials,
} from "../../common/api-clients/dandanplay.js";
import {
  DANMAKU_SETTINGS_KEY,
  getDanmakuSettingsView,
  refreshDanmakuSettings,
  testDanmakuSettings,
  updateDanmakuSettings,
} from "../../services/v2/anime/danmaku-settings.js";
import { getSiteSetting, setSiteSetting } from "../../services/v2/site/setting.js";

const TEST_HOST = "http://127.0.0.1:8788";

async function resetSetting(value: unknown) {
  await setSiteSetting(DANMAKU_SETTINGS_KEY, value);
  await refreshDanmakuSettings(true);
}

beforeEach(async () => {
  vi.clearAllMocks();
  mockSearch.mockResolvedValue([]);
  await resetSetting(null);
});

describe("getDanmakuSettingsView", () => {
  it("未设置时返回默认上游地址且未配置", async () => {
    const view = await getDanmakuSettingsView();
    expect(view).toEqual({
      host: DEFAULT_DANDANPLAY_HOST,
      appId: "",
      appSecret: "",
      configured: false,
    });
  });

  it("缺 AppSecret 时仍视为未配置", async () => {
    await resetSetting({ host: TEST_HOST, appId: "app" });
    const view = await getDanmakuSettingsView();
    expect(view.configured).toBe(false);
  });
});

describe("updateDanmakuSettings", () => {
  it("保存后立即注入 API 客户端凭证", async () => {
    const view = await updateDanmakuSettings({
      host: TEST_HOST,
      appId: "my-app",
      appSecret: "my-secret",
    });

    expect(view.configured).toBe(true);
    expect(getDandanplayCredentials()).toEqual({
      host: TEST_HOST,
      appId: "my-app",
      appSecret: "my-secret",
    });
  });

  it("部分更新保留既有字段", async () => {
    await updateDanmakuSettings({
      host: TEST_HOST,
      appId: "my-app",
      appSecret: "my-secret",
    });
    const view = await updateDanmakuSettings({ appId: "renamed" });

    expect(view).toMatchObject({
      host: TEST_HOST,
      appId: "renamed",
      appSecret: "my-secret",
      configured: true,
    });
  });

  it("清空 AppSecret 后客户端凭证被撤销", async () => {
    await updateDanmakuSettings({
      host: TEST_HOST,
      appId: "my-app",
      appSecret: "my-secret",
    });
    const view = await updateDanmakuSettings({ appSecret: "" });

    expect(view.configured).toBe(false);
    expect(getDandanplayCredentials()).toBeNull();
  });

  it("空地址回落到默认上游", async () => {
    const view = await updateDanmakuSettings({ host: "" });
    expect(view.host).toBe(DEFAULT_DANDANPLAY_HOST);
  });
});

describe("refreshDanmakuSettings", () => {
  it("非强制刷新命中内存缓存，不重复读库", async () => {
    await refreshDanmakuSettings(true);
    const readCount = mockGetSiteSetting.mock.calls.length;

    await refreshDanmakuSettings();
    await refreshDanmakuSettings();
    expect(mockGetSiteSetting.mock.calls.length).toBe(readCount);
  });

  it("后台保存会立即刷新缓存", async () => {
    await refreshDanmakuSettings(true);
    await updateDanmakuSettings({ appId: "cached-app", appSecret: "cached-secret" });
    expect(getDandanplayCredentials()?.appId).toBe("cached-app");
  });
});

describe("testDanmakuSettings", () => {
  it("未配置时提示先填写凭证，且不请求上游", async () => {
    const result = await testDanmakuSettings();
    expect(result.ok).toBe(false);
    expect(result.message).toContain("AppId");
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("凭证可用时返回成功", async () => {
    await updateDanmakuSettings({
      host: TEST_HOST,
      appId: "my-app",
      appSecret: "my-secret",
    });
    const result = await testDanmakuSettings();
    expect(result.ok).toBe(true);
    expect(mockSearch).toHaveBeenCalledTimes(1);
  });

  it("应用不存在时给出可读提示", async () => {
    await updateDanmakuSettings({
      host: TEST_HOST,
      appId: "bad-app",
      appSecret: "bad-secret",
    });
    mockSearch.mockRejectedValue(new DanmakuUpstreamError("搜索弹幕库失败", 3));

    const result = await testDanmakuSettings();
    expect(result.ok).toBe(false);
    expect(result.message).toBe("AppId 无效或应用未通过审核");
  });

  it("网络异常时给出错误信息", async () => {
    await updateDanmakuSettings({
      host: TEST_HOST,
      appId: "my-app",
      appSecret: "my-secret",
    });
    mockSearch.mockRejectedValue(new Error("connect ECONNREFUSED"));

    const result = await testDanmakuSettings();
    expect(result.ok).toBe(false);
    expect(result.message).toContain("ECONNREFUSED");
  });
});
