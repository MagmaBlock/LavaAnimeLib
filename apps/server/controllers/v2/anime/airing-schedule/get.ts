import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { getAiringScheduleQuerySchema } from "../../../../schemas/v2/anime/airing-schedule/get.js";
import { getAiringSchedule as getAiringScheduleService } from "../../../../services/v2/anime/airing-schedule.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";

export async function getAiringSchedule(req: Request, res: Response): Promise<void> {
  const query = parseQuery(getAiringScheduleQuerySchema, req, res);
  if (!query) return;

  try {
    const data = await getAiringScheduleService({
      scope: query.scope,
      userID: req.user?.id ?? null,
    });
    return success(res, data);
  } catch (error) {
    log.error(error);
    return serverError(res);
  }
}
