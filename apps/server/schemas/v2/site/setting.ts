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
  "recent_update_source",
] as const;

// 允许未登录读取的设置项。只放页面渲染必需的公开内容：
// 含密钥、后台内部配置的设置项（例如弹幕服务的 appSecret）不要加入这里，
// 管理员通过 /v2/admin/site-setting/get 读取。
export const publicSiteSettingKeys = [
  "site_name",
  "siteCustomHtml",
  "indexActivityCard",
  "headerData",
  "homeCollections",
  "siteInfo",
] as const;

export function isPublicSiteSetting(key: string): boolean {
  return (publicSiteSettingKeys as readonly string[]).includes(key);
}

export const setSiteSettingBodySchema = z.object({
  key: z.enum(siteSettingKeys, { message: "不支持的设置项" }),
  value: z.unknown().refine(v => v != null, "value is required"),
});
