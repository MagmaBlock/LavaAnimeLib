import { z } from "zod";

export const updateDanmakuSettingsBodySchema = z.object({
  enabled: z.boolean().optional(),
  baseUrl: z
    .string()
    .trim()
    .min(1, "上游地址不能为空")
    .max(256, "上游地址过长")
    .optional(),
  appId: z.string().trim().max(128, "AppId 过长").optional(),
  appSecret: z.string().trim().max(256, "AppSecret 过长").optional(),
  /** 显式清空已存密钥，和「留空不修改」区分开 */
  clearAppSecret: z.boolean().optional(),
  chConvert: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  cacheTtlMinutes: z
    .number()
    .int("缓存时长必须是整数")
    .min(5, "缓存时长最少 5 分钟")
    .max(1440, "缓存时长最多 1440 分钟")
    .optional(),
  /** 自建 danmu_api 渠道白名单；空数组表示全部渠道 */
  allowedSources: z
    .array(z.string().trim().min(1).max(40))
    .max(64)
    .optional(),
});

/** 空 body 时默认 {}（测已保存配置并写回 lastTest*） */
export const testDanmakuSettingsBodySchema = updateDanmakuSettingsBodySchema.default({});
