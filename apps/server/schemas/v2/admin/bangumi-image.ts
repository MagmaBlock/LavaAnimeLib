import { z } from "zod";
import { BANGUMI_IMAGE_SIZES } from "../../../common/tools/bangumi-image.js";

export const updateBangumiImageSettingsBodySchema = z.object({
  enabled: z.boolean().optional(),
  baseUrl: z.string().trim().max(500).optional(),
  size: z.enum(BANGUMI_IMAGE_SIZES).optional(),
  suffix: z.string().trim().max(200).optional(),
});
