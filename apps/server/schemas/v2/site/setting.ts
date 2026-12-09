import { z } from "zod";

export const getSiteSettingQuerySchema = z.object({
  key: z.string().min(1),
});

// 可写的站点设置项白名单。新增设置项时必须同步加入，避免接口被用于写入任意 key。
export const siteSettingKeys = [
  "siteCustomHtml",
  "indexActivityCard",
  "headerData",
  "homeCollections",
  "siteInfo",
] as const;

export const setSiteSettingBodySchema = z.object({
  key: z.enum(siteSettingKeys, { message: "不支持的设置项" }),
  value: z.unknown().refine(v => v != null, "value is required"),
});
