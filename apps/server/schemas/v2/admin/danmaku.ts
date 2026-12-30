import { z } from "zod";

export const updateDanmakuSettingsBodySchema = z.object({
  host: z.string().trim().url("上游地址不合法").max(256).optional(),
  appId: z.string().trim().max(128).optional(),
  appSecret: z.string().trim().max(256).optional(),
});
