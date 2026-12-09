import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { libraryScanBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  LibraryScanRejectedError,
  executeLibraryScan,
  getLibraryScanStatus,
  startLibraryScan,
} from "../../../../services/v2/anime/library-scan.js";

export async function adminAnimeLibraryScan(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(libraryScanBodySchema, req, res);
  if (!body) return;

  try {
    const result = await startLibraryScan(body.driveIds);
    if ("busy" in result) {
      badRequest(res, "已有扫描任务正在执行，请等待完成");
      return;
    }

    executeLibraryScan(result.job).catch((error) => {
      log.error(error, "手动番剧扫描失败");
    });
    success(res, { jobId: result.job.jobId }, "扫描已开始");
  } catch (error) {
    if (error instanceof LibraryScanRejectedError) {
      badRequest(res, error.message);
      return;
    }
    log.error(error);
    serverError(res);
  }
}

export async function adminAnimeLibraryScanStatus(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    success(res, getLibraryScanStatus());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
