import { describe, it, expect, beforeEach } from "vitest";
import {
  applyMailSettingsInput,
  DEFAULT_MAIL_SETTINGS,
  getMailSettings,
  invalidateMailSettingsCache,
  isMailConfigured,
  normalizeMailSettings,
  toAdminMailSettings,
  updateMailSettings,
} from "../../services/v2/system/mail-settings.js";

beforeEach(() => {
  invalidateMailSettingsCache();
});

describe("normalizeMailSettings", () => {
  it("空值回退完整默认配置", () => {
    const settings = normalizeMailSettings(null);
    expect(settings).toEqual(DEFAULT_MAIL_SETTINGS);
  });

  it("脏字段逐个回退，不影响其它字段", () => {
    const settings = normalizeMailSettings({
      enabled: "yes",
      host: "  smtp.example.com  ",
      port: "abc",
      secure: "true",
      requireTLS: 1,
      user: 123,
      password: null,
      fromAddress: "no-reply@example.com",
      fromName: "",
      lastTestOk: "ok",
      lastTestAt: 123,
    });

    expect(settings.enabled).toBe(false);
    expect(settings.host).toBe("smtp.example.com");
    expect(settings.port).toBe(465);
    // 非法布尔值回退默认值，而不是被当成 false
    expect(settings.secure).toBe(true);
    expect(settings.requireTLS).toBe(false);
    expect(settings.user).toBe("");
    expect(settings.password).toBe("");
    expect(settings.fromAddress).toBe("no-reply@example.com");
    expect(settings.fromName).toBe(DEFAULT_MAIL_SETTINGS.fromName);
    expect(settings.lastTestOk).toBeNull();
    expect(settings.lastTestAt).toBeNull();
  });
});

describe("isMailConfigured", () => {
  const base = {
    ...DEFAULT_MAIL_SETTINGS,
    host: "smtp.example.com",
    port: 465,
    fromAddress: "no-reply@example.com",
  };

  it("开关关闭时一律视为未配置", () => {
    expect(isMailConfigured({ ...base, enabled: false })).toBe(false);
  });

  it("主机 / 发件人缺失时视为未配置", () => {
    expect(isMailConfigured({ ...base, enabled: true, host: "" })).toBe(false);
    expect(isMailConfigured({ ...base, enabled: true, fromAddress: "" })).toBe(false);
  });

  it("免认证中继（用户名密码为空）也算已配置", () => {
    expect(isMailConfigured({ ...base, enabled: true, user: "", password: "" })).toBe(true);
  });
});

describe("updateMailSettings 密码契约", () => {
  it("首次保存写入密码，后端视图永不回传明文", async () => {
    await updateMailSettings({
      enabled: true,
      host: "smtp.example.com",
      port: 587,
      secure: false,
      requireTLS: true,
      user: "no-reply@example.com",
      password: "smtp-secret",
      fromAddress: "no-reply@example.com",
      fromName: "熔岩番剧库",
    });

    const settings = await getMailSettings();
    expect(settings.password).toBe("smtp-secret");

    const adminView = toAdminMailSettings(settings);
    expect("password" in adminView).toBe(false);
    expect(adminView.hasPassword).toBe(true);
    expect(adminView.configured).toBe(true);
    expect(JSON.stringify(adminView)).not.toContain("smtp-secret");
  });

  it("不传密码或传空串时保留原密码", async () => {
    await updateMailSettings({ password: "keep-me" });

    await updateMailSettings({ host: "smtp2.example.com" });
    expect((await getMailSettings()).password).toBe("keep-me");

    await updateMailSettings({ password: "" });
    expect((await getMailSettings()).password).toBe("keep-me");
  });

  it("clearPassword 才会真正清空密码", async () => {
    await updateMailSettings({ password: "clear-me" });
    await updateMailSettings({ clearPassword: true });

    const settings = await getMailSettings();
    expect(settings.password).toBe("");
    expect(toAdminMailSettings(settings).hasPassword).toBe(false);

    // 清理测试状态，避免影响其它用例
    await updateMailSettings({ enabled: false });
  });
});

describe("applyMailSettingsInput", () => {
  it("只合并传入字段，不落库", () => {
    const current = normalizeMailSettings({
      enabled: true,
      host: "smtp.example.com",
      password: "stored",
    });
    const merged = applyMailSettingsInput(current, {
      host: "smtp-new.example.com",
      password: "",
    });

    expect(merged.host).toBe("smtp-new.example.com");
    expect(merged.password).toBe("stored");
    expect(merged.enabled).toBe(true);
    expect(current.host).toBe("smtp.example.com");
  });
});
