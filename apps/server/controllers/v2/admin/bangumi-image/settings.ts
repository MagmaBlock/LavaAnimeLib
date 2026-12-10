import type { Request, Response } from "express";
import { ZodError } from "zod";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { updateBangumiImageSettingsBodySchema } from "../../../../schemas/v2/admin/bangumi-image.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  getBangumiImageSettings,
  updateBangumiImageSettings,
} from "../../../../services/v2/bangumi/image-settings.js";
import { invalidateRecentUpdateCache } from "../../../../services/v2/anime/recent-update.js";

export async function getBangumiImageSettingsController(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    success(res, await getBangumiImageSettings());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}

export async function updateBangumiImageSettingsController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(updateBangumiImageSettingsBodySchema, req, res);
  if (!body) return;
  try {
    const settings = await updateBangumiImageSettings(body);
    // 首页最近更新缓存里带着海报地址，设置保存后立即失效。
    invalidateRecentUpdateCache();
    success(res, settings, "保存成功");
  } catch (error) {
    if (error instanceof ZodError) {
      return badRequest(
        res,
        error.issues.map((issue) => issue.message).join("；")
      );
    }
    log.error(error);
    serverError(res);
  }
}
