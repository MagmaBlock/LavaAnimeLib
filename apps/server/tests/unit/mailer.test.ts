import { describe, it, expect, beforeEach, vi } from "vitest";

const { createTransportMock, sendMailMock } = vi.hoisted(() => {
  const sendMailMock = vi.fn(async () => ({ messageId: "test-message" }));
  const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));
  return { createTransportMock, sendMailMock };
});

vi.mock("nodemailer", () => ({
  default: { createTransport: createTransportMock },
}));

import {
  MailNotConfiguredError,
  MailSendError,
  mapMailError,
  resetMailTransportCache,
  sendMail,
  sendMailWithSettings,
} from "../../services/v2/system/mailer.js";
import {
  normalizeMailSettings,
  updateMailSettings,
  invalidateMailSettingsCache,
} from "../../services/v2/system/mail-settings.js";

function createSettings(overrides: Record<string, unknown> = {}) {
  return normalizeMailSettings({
    enabled: true,
    host: "smtp.example.com",
    port: 465,
    secure: true,
    user: "no-reply@example.com",
    password: "secret",
    fromAddress: "no-reply@example.com",
    fromName: "熔岩番剧库",
    ...overrides,
  });
}

const mail = {
  to: "user@example.com",
  subject: "测试主题",
  text: "测试正文",
  html: "<p>测试正文</p>",
};

beforeEach(() => {
  resetMailTransportCache();
  invalidateMailSettingsCache();
  createTransportMock.mockClear();
  sendMailMock.mockClear();
});

describe("sendMailWithSettings", () => {
  it("按配置创建传输器并发送", async () => {
    await sendMailWithSettings(mail, createSettings());

    expect(createTransportMock).toHaveBeenCalledTimes(1);
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.example.com",
        port: 465,
        secure: true,
        requireTLS: false,
        auth: { user: "no-reply@example.com", pass: "secret" },
        pool: false,
      })
    );
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: "熔岩番剧库", address: "no-reply@example.com" },
        to: "user@example.com",
        subject: "测试主题",
      })
    );
  });

  it("用户名为空时走免认证中继", async () => {
    await sendMailWithSettings(mail, createSettings({ user: "", password: "" }));
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ auth: undefined })
    );
  });

  it("STARTTLS 配置会传递 requireTLS", async () => {
    await sendMailWithSettings(
      mail,
      createSettings({ port: 587, secure: false, requireTLS: true })
    );
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ port: 587, secure: false, requireTLS: true })
    );
  });

  it("相同配置复用传输器，改主机后重建", async () => {
    await sendMailWithSettings(mail, createSettings());
    await sendMailWithSettings(mail, createSettings());
    expect(createTransportMock).toHaveBeenCalledTimes(1);

    await sendMailWithSettings(mail, createSettings({ host: "smtp2.example.com" }));
    expect(createTransportMock).toHaveBeenCalledTimes(2);
  });

  it("缺少主机 / 端口 / 发件人时拒绝发送", async () => {
    await expect(
      sendMailWithSettings(mail, createSettings({ fromAddress: "" }))
    ).rejects.toBeInstanceOf(MailNotConfiguredError);
  });

  it("SMTP 错误映射成 MailSendError", async () => {
    sendMailMock.mockRejectedValueOnce({ code: "EAUTH", responseCode: 535 });

    await expect(sendMailWithSettings(mail, createSettings())).rejects.toMatchObject({
      name: "MailSendError",
      code: "EAUTH",
      responseCode: 535,
    });
  });
});

describe("sendMail", () => {
  it("未开启邮件服务时抛 MailNotConfiguredError", async () => {
    await updateMailSettings({ enabled: false });
    await expect(sendMail(mail)).rejects.toBeInstanceOf(MailNotConfiguredError);
  });

  it("已配置时按库里的设置发送", async () => {
    await updateMailSettings({
      enabled: true,
      host: "smtp.example.com",
      port: 465,
      secure: true,
      user: "no-reply@example.com",
      password: "secret",
      fromAddress: "no-reply@example.com",
    });

    await sendMail(mail);
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    await updateMailSettings({ enabled: false });
  });
});

describe("mapMailError", () => {
  const cases: Array<[string, string]> = [
    ["EAUTH", "认证失败"],
    ["ECONNECTION", "无法连接服务器"],
    ["ETIMEDOUT", "连接超时"],
    ["ESOCKET", "连接中断"],
    ["EDNS", "域名解析失败"],
    ["EENVELOPE", "发件人或收件人地址被拒绝"],
    ["EMESSAGE", "邮件内容被服务端拒绝"],
  ];

  it.each(cases)("%s 映射为可读提示", (code, hint) => {
    const error = mapMailError({ code });
    expect(error).toBeInstanceOf(MailSendError);
    expect(error.code).toBe(code);
    expect(error.message).toContain(hint);
  });

  it("未知错误回退通用文案", () => {
    const error = mapMailError(new Error("boom"));
    expect(error.message).toContain("邮件发送失败");
    expect(error.code).toBeUndefined();
  });
});
