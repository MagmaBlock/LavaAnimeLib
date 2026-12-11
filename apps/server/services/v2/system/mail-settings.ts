import { getSiteSetting, setSiteSetting } from "../site/setting.js";

/** settings 表里存 SMTP 配置的 key。 */
export const MAIL_SETTINGS_KEY = "mail_smtp";

export interface MailSettings {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user: string;
  /** 明文存库，但任何接口都不会回传；见 toAdminMailSettings */
  password: string;
  fromAddress: string;
  fromName: string;
  replyTo: string;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string;
}

export interface AdminMailSettings extends Omit<MailSettings, "password"> {
  hasPassword: boolean;
  configured: boolean;
}

export interface MailSettingsInput {
  enabled?: boolean;
  host?: string;
  port?: number;
  secure?: boolean;
  requireTLS?: boolean;
  user?: string;
  password?: string;
  fromAddress?: string;
  fromName?: string;
  replyTo?: string;
  /** 显式清空密码（用于改成免认证的内网中继） */
  clearPassword?: boolean;
}

export const DEFAULT_MAIL_SETTINGS: MailSettings = {
  enabled: false,
  host: "",
  port: 465,
  secure: true,
  requireTLS: false,
  user: "",
  password: "",
  fromAddress: "",
  fromName: "熔岩番剧库",
  replyTo: "",
  lastTestAt: null,
  lastTestOk: null,
  lastTestError: "",
};

/** 后台保存后立即生效；公开接口每次请求都会读，短 TTL 避免反复查库。 */
const CACHE_TTL_MS = 10_000;
let cachedSettings: MailSettings | null = null;
let cacheExpiresAt = 0;

function readString(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== "string") return fallback;
  return value.slice(0, maxLength);
}

/**
 * 容错归一化：settings 里可能是历史脏数据，任何一个坏字段都不能让后台 500。
 * 逐个字段回退默认值，而不是整体 parse 失败。
 */
export function normalizeMailSettings(raw: unknown): MailSettings {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const rawPort = Number(input.port);
  const port =
    Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535
      ? rawPort
      : DEFAULT_MAIL_SETTINGS.port;

  return {
    enabled: input.enabled === true,
    host: readString(input.host, "", 255).trim(),
    port,
    secure:
      typeof input.secure === "boolean"
        ? input.secure
        : DEFAULT_MAIL_SETTINGS.secure,
    requireTLS:
      typeof input.requireTLS === "boolean"
        ? input.requireTLS
        : DEFAULT_MAIL_SETTINGS.requireTLS,
    user: readString(input.user, "", 255).trim(),
    password: readString(input.password, "", 512),
    fromAddress: readString(input.fromAddress, "", 200).trim(),
    fromName:
      readString(input.fromName, "", 100).trim() ||
      DEFAULT_MAIL_SETTINGS.fromName,
    replyTo: readString(input.replyTo, "", 200).trim(),
    lastTestAt:
      typeof input.lastTestAt === "string" && input.lastTestAt
        ? input.lastTestAt
        : null,
    lastTestOk:
      typeof input.lastTestOk === "boolean" ? input.lastTestOk : null,
    lastTestError: readString(input.lastTestError, "", 300),
  };
}

/** 站内是否应该展示邮件相关的入口：主机、端口、发件人齐备且开关打开。 */
export function isMailConfigured(settings: MailSettings): boolean {
  return (
    settings.enabled &&
    settings.host.length > 0 &&
    settings.port >= 1 &&
    settings.fromAddress.length > 0
  );
}

export async function getMailSettings(): Promise<MailSettings> {
  if (cachedSettings && Date.now() < cacheExpiresAt) return cachedSettings;

  const raw = await getSiteSetting(MAIL_SETTINGS_KEY);
  cachedSettings = normalizeMailSettings(raw);
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return cachedSettings;
}

export function invalidateMailSettingsCache(): void {
  cachedSettings = null;
  cacheExpiresAt = 0;
}

/**
 * 把表单输入合并进当前配置，不落库。
 * 密码契约：不传或传空串 = 保留原密码；clearPassword = 清空；非空 = 覆盖。
 */
export function applyMailSettingsInput(
  current: MailSettings,
  input: MailSettingsInput
): MailSettings {
  const next: MailSettings = { ...current };

  if (typeof input.enabled === "boolean") next.enabled = input.enabled;
  if (typeof input.host === "string") next.host = input.host.trim().slice(0, 255);
  if (typeof input.port === "number") next.port = input.port;
  if (typeof input.secure === "boolean") next.secure = input.secure;
  if (typeof input.requireTLS === "boolean") next.requireTLS = input.requireTLS;
  if (typeof input.user === "string") next.user = input.user.trim().slice(0, 255);
  if (typeof input.fromAddress === "string") {
    next.fromAddress = input.fromAddress.trim().slice(0, 200);
  }
  if (typeof input.fromName === "string") {
    next.fromName =
      input.fromName.trim().slice(0, 100) || DEFAULT_MAIL_SETTINGS.fromName;
  }
  if (typeof input.replyTo === "string") {
    next.replyTo = input.replyTo.trim().slice(0, 200);
  }

  if (input.clearPassword) {
    next.password = "";
  } else if (typeof input.password === "string" && input.password !== "") {
    next.password = input.password.slice(0, 512);
  }

  return next;
}

export async function updateMailSettings(
  input: MailSettingsInput
): Promise<MailSettings> {
  const next = applyMailSettingsInput(await getMailSettings(), input);

  await setSiteSetting(MAIL_SETTINGS_KEY, next);
  cachedSettings = next;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return next;
}

/** 记录后台"发送测试邮件"的结果，供设置页展示。 */
export async function recordMailTestResult(
  ok: boolean,
  errorMessage = ""
): Promise<MailSettings> {
  const current = await getMailSettings();
  const next: MailSettings = {
    ...current,
    lastTestAt: new Date().toISOString(),
    lastTestOk: ok,
    lastTestError: ok ? "" : errorMessage.slice(0, 300),
  };
  await setSiteSetting(MAIL_SETTINGS_KEY, next);
  cachedSettings = next;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return next;
}

/** 给管理后台的视图：永远不包含密码明文。 */
export function toAdminMailSettings(settings: MailSettings): AdminMailSettings {
  const { password, ...rest } = settings;
  return {
    ...rest,
    hasPassword: password.length > 0,
    configured: isMailConfigured(settings),
  };
}
