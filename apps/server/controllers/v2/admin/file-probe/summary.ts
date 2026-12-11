import type { Request, Response } from "express";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { getFileProbeAdminSummary } from "../../../../services/v2/admin/file-probe.js";

export async function adminFileProbeSummary(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    success(res, await getFileProbeAdminSummary());
  } catch (error) {
    log.error(error, "获取编码探测概览失败");
    serverError(res);
  }
}
