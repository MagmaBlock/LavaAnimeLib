import type { Request, Response } from "express";
import { parseQuery, parseBody } from "../../../common/tools/parse-request.js";
import {
  getSiteSettingQuerySchema,
  isPublicSiteSetting,
  setSiteSettingBodySchema,
} from "../../../schemas/v2/site/setting.js";
import { getSiteSetting as getSiteSettingService, setSiteSetting as setSiteSettingService } from "../../../services/v2/site/setting.js";
import success from "../../../common/response/success.js";
import badRequest from "../../../common/response/bad-request.js";
import notFound from "../../../common/response/not-found.js";
import serverError from "../../../common/response/server-error.js";
import { log } from "../../../common/tools/logger.js";
import {
  RECENT_UPDATE_SOURCE_KEY,
  invalidateRecentUpdateCache,
} from "../../../services/v2/anime/recent-update.js";

export async function getSiteSetting(req: Request, res: Response): Promise<void> {
  const query = parseQuery(getSiteSettingQuerySchema, req, res);
  if (!query) return;
  const { key } = query;

  // 非公开设置项统一按不存在处理，避免向未登录访客暴露密钥或内部配置。
  if (!isPublicSiteSetting(key)) {
    return notFound(res);
  }

  try {
    const result = await getSiteSettingService(key);
    if (result !== null) {
      return success(res, result);
    } else {
      return notFound(res);
    }
  } catch (error) {
    log.error(error);
    return serverError(res);
  }
}

export async function setSiteSetting(req: Request, res: Response): Promise<void> {
  const body = parseBody(setSiteSettingBodySchema, req, res);
  if (!body) return;
  const { key, value } = body;

  if (
    key === RECENT_UPDATE_SOURCE_KEY &&
    value !== "file_index" &&
    value !== "upload_message"
  ) {
    return badRequest(res, "recent_update_source 只能是 file_index 或 upload_message");
  }

  try {
    await setSiteSettingService(key, value);
    if (key === RECENT_UPDATE_SOURCE_KEY) invalidateRecentUpdateCache();
    return success(res, undefined);
  } catch (error) {
    log.error(error);
    return serverError(res);
  }
}
