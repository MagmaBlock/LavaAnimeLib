import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { presenceHistoryQuerySchema } from "../../../../schemas/v2/presence/heartbeat.js";
import { getPresenceHistory } from "../../../../services/v2/presence/history.js";

export async function getPresenceHistoryController(
  req: Request,
  res: Response
): Promise<void> {
  const query = parseQuery(presenceHistoryQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await getPresenceHistory(query.hours));
  } catch (error) {
    log.error(error, "获取在线趋势失败");
    return serverError(res);
  }
}
