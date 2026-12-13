import type { Request, Response } from "express";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { getPresenceSummary } from "../../../../services/v2/presence/view.js";

export async function getPresenceSummaryController(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    success(res, await getPresenceSummary());
  } catch (error) {
    log.error(error, "获取实时在线概览失败");
    return serverError(res);
  }
}
