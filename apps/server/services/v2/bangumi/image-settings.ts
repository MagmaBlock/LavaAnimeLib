import { z } from "zod";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";
import {
  BANGUMI_IMAGE_SIZES,
  BANGUMI_ORIG_IMAGE_HOST,
  normalizeBangumiImageBaseUrl,
  type BangumiImageConfig,
  type BangumiImageSize,
} from "../../../common/tools/bangumi-image.js";

export const BANGUMI_IMAGE_SETTINGS_KEY = "bangumi_image";

export type BangumiImageSettings = BangumiImageConfig;

const DEFAULT_SETTINGS: BangumiImageSettings = {
  enabled: false,
  baseUrl: BANGUMI_ORIG_IMAGE_HOST,
  size: "large",
  suffix: "",
};

/**
 * 设置接口在每次请求中都会读取；用短 TTL 缓存避免每个接口都查一次 settings 表。
 * 管理端保存时立即失效缓存，保证同一进程内开关即刻生效。
 */
const CACHE_TTL_MS = 10_000;
let cachedSettings: BangumiImageSettings | null = null;
let cacheExpiresAt = 0;

function isHttpUrl(value: string): boolean {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname.length > 0 &&
      url.username === "" &&
      url.password === "" &&
      url.search === "" &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

const settingsSchema = z
  .object({
    enabled: z.boolean(),
    baseUrl: z
      .string()
      .trim()
      .max(500)
      .refine((value) => value === "" || isHttpUrl(value), {
        message: "镜像地址必须是完整的 http 或 https 地址",
      }),
    size: z.enum(BANGUMI_IMAGE_SIZES),
    suffix: z
      .string()
      .trim()
      .max(200)
      .refine((value) => value === "" || /^[/?]/.test(value), {
        message: "后缀必须以 / 或 ? 开头",
      })
      .refine((value) => !/[\s#]/.test(value), {
        message: "后缀不能包含空格或 #",
      }),
  })
  .superRefine((value, ctx) => {
    if (value.enabled && !value.baseUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["baseUrl"],
        message: "开启镜像时必须填写镜像地址",
      });
    }
  });

function normalizeSettings(raw: unknown): BangumiImageSettings {
  const input =
    raw && typeof raw === "object"
      ? (raw as Partial<Record<keyof BangumiImageSettings, unknown>>)
      : {};

  const parsed = settingsSchema.parse({
    enabled:
      typeof input.enabled === "boolean"
        ? input.enabled
        : DEFAULT_SETTINGS.enabled,
    baseUrl:
      typeof input.baseUrl === "string"
        ? input.baseUrl
        : DEFAULT_SETTINGS.baseUrl,
    size:
      typeof input.size === "string" &&
      (BANGUMI_IMAGE_SIZES as readonly string[]).includes(input.size)
        ? (input.size as BangumiImageSize)
        : DEFAULT_SETTINGS.size,
    suffix:
      typeof input.suffix === "string"
        ? input.suffix
        : DEFAULT_SETTINGS.suffix,
  });

  return {
    ...parsed,
    baseUrl: normalizeBangumiImageBaseUrl(parsed.baseUrl),
  };
}

export async function getBangumiImageSettings(): Promise<BangumiImageSettings> {
  if (cachedSettings && Date.now() < cacheExpiresAt) return cachedSettings;

  const raw = await getSiteSetting(BANGUMI_IMAGE_SETTINGS_KEY);
  cachedSettings = normalizeSettings(raw);
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return cachedSettings;
}

export async function updateBangumiImageSettings(
  input: Partial<BangumiImageSettings>
): Promise<BangumiImageSettings> {
  const current = await getBangumiImageSettings();
  const next = normalizeSettings({ ...current, ...input });
  await setSiteSetting(BANGUMI_IMAGE_SETTINGS_KEY, next);
  cachedSettings = next;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return next;
}

export function invalidateBangumiImageSettingsCache(): void {
  cachedSettings = null;
  cacheExpiresAt = 0;
}
