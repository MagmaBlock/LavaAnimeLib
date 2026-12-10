import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { getSiteSettingQuerySchema } from "../../../../schemas/v2/site/setting.js";
import { getSiteSetting as getSiteSettingService } from "../../../../services/v2/site/setting.js";
import success from "../../../../common/response/success.js";
import notFound from "../../../../common/response/not-found.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";

export async function getAdminSiteSetting(req: Request, res: Response): Promise<void> {
  const query = parseQuery(getSiteSettingQuerySchema, req, res);
  if (!query) return;
  const { key } = query;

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
