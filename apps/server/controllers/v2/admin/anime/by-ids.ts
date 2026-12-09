import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { getAnimesAdminByIdsBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { getAnimeAdminByIds } from "../../../../services/v2/admin/anime.js";

export async function getAnimesAdminByIdsController(req: Request, res: Response): Promise<void> {
  const body = parseBody(getAnimesAdminByIdsBodySchema, req, res);
  if (!body) return;
  try {
    const result = await getAnimeAdminByIds(body.ids);
    success(res, result);
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
