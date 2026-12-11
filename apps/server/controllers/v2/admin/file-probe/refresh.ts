import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { fileProbeRefreshBodySchema } from "../../../../schemas/v2/admin/file-probe.js";
import success from "../../../../common/response/success.js";
import notFound from "../../../../common/response/not-found.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  refreshFileProbe,
  refreshFileProbeBatch,
} from "../../../../services/v2/admin/file-probe.js";

export async function adminRefreshFileProbe(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(fileProbeRefreshBodySchema, req, res);
  if (!body) return;

  try {
    if ("scope" in body) {
      const result = await refreshFileProbeBatch(body.scope, body.limit);
      return success(res, result, "批量探测完成");
    }

    const meta = await refreshFileProbe(body.driveId, body.path);
    return success(res, meta, "探测完成");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "文件不在有效视频索引中" || message === "存储节点不存在") {
      return notFound(res, message);
    }
    log.error(error, "手动刷新文件编码探测失败");
    return serverError(res, message);
  }
}
