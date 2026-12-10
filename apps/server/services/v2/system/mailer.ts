import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { log } from "../../../common/tools/logger.js";
import {
  getMailSettings,
  isMailConfigured,
  type MailSettings,
} from "./mail-settings.js";

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** SMTP 没配好 / 被管理员关掉。 */
export class MailNotConfiguredError extends Error {
  constructor(message = "站点尚未开启邮件服务") {
    super(message);
    this.name = "MailNotConfiguredError";
  }
}

/** SMTP 发送失败，message 是给管理员看的中文提示。 */
export class MailSendError extends Error {
  readonly code?: string;
  readonly responseCode?: number;

  constructor(message: string, code?: string, responseCode?: number) {
    super(message);
    this.name = "MailSendError";
    this.code = code;
    this.responseCode = responseCode;
  }
}

const ERROR_HINTS: Record<string, string> = {
  EAUTH:
    "认证失败：请检查用户名与密码（部分服务商要求填写授权码而非登录密码）",
  ECONNECTION:
    "无法连接服务器：请检查主机、端口、加密方式与服务器出站防火墙",
  ETIMEDOUT: "连接超时：请检查主机、端口与服务器出站防火墙",
  ESOCKET:
    "连接中断：请确认加密方式与端口是否匹配（465 用 SSL，587 用 STARTTLS）",
  EDNS: "域名解析失败：请检查 SMTP 主机名",
  EENVELOPE:
    "发件人或收件人地址被拒绝：请确认发件地址已在服务商侧完成验证",
  EMESSAGE: "邮件内容被服务端拒绝，请检查发件人地址与内容",
};

/** 把 nodemailer 的错误压成一句人话，只给管理员看。 */
export function mapMailError(error: unknown): MailSendError {
  const rawCode = (error as { code?: unknown })?.code;
  const code = typeof rawCode === "string" ? rawCode : undefined;
  const rawResponseCode = (error as { responseCode?: unknown })?.responseCode;
  const responseCode =
    typeof rawResponseCode === "number" ? rawResponseCode : undefined;

  const hint = code ? ERROR_HINTS[code] : undefined;
  return new MailSendError(
    hint ?? "邮件发送失败，请查看服务端日志",
    code,
    responseCode
  );
}

interface CachedTransport {
  fingerprint: string;
  transport: Transporter;
}

let cachedTransport: CachedTransport | null = null;

function transportFingerprint(settings: MailSettings): string {
  return JSON.stringify([
    settings.host,
    settings.port,
    settings.secure,
    settings.requireTLS,
    settings.user,
    settings.password,
  ]);
}

function createTransport(settings: MailSettings): Transporter {
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    // secure=true 时本身就走隐式 TLS，requireTLS 无意义
    requireTLS: settings.secure ? false : settings.requireTLS,
    auth: settings.user
      ? { user: settings.user, pass: settings.password }
      : undefined,
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // 低发信量，不维护长连接：改完配置立即生效，也不会有僵死 socket
    pool: false,
    logger: false,
    debug: false,
    // 模板全部由服务端生成，不需要从文件/URL 取内容
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

function getTransport(settings: MailSettings): Transporter {
  const fingerprint = transportFingerprint(settings);
  if (cachedTransport?.fingerprint === fingerprint) {
    return cachedTransport.transport;
  }
  const transport = createTransport(settings);
  cachedTransport = { fingerprint, transport };
  return transport;
}

/** 仅供测试使用：丢弃缓存的传输器，避免用例之间串配置。 */
export function resetMailTransportCache(): void {
  cachedTransport = null;
}

async function sendWithSettings(
  mail: OutgoingMail,
  settings: MailSettings
): Promise<void> {
  try {
    await getTransport(settings).sendMail({
      from: { name: settings.fromName, address: settings.fromAddress },
      replyTo: settings.replyTo || undefined,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  } catch (error) {
    log.error(
      {
        code: (error as { code?: unknown })?.code,
        responseCode: (error as { responseCode?: unknown })?.responseCode,
        host: settings.host,
        port: settings.port,
      },
      "SMTP 发送失败"
    );
    throw mapMailError(error);
  }
}

export async function sendMail(mail: OutgoingMail): Promise<void> {
  const settings = await getMailSettings();
  if (!isMailConfigured(settings)) throw new MailNotConfiguredError();
  await sendWithSettings(mail, settings);
}

/**
 * 后台「发送测试邮件」专用：忽略 enabled 开关，允许管理员启用前先验证连通性。
 * settings 可以带上前端未保存的表单值。
 */
export async function sendMailWithSettings(
  mail: OutgoingMail,
  settings: MailSettings
): Promise<void> {
  if (!settings.host || !settings.port || !settings.fromAddress) {
    throw new MailNotConfiguredError("请先填写 SMTP 主机、端口与发件人地址");
  }
  await sendWithSettings(mail, { ...settings, enabled: true });
}
