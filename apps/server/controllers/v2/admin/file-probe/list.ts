import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { fileProbeListQuerySchema } from "../../../../schemas/v2/admin/file-probe.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { listFileProbeAdmin } from "../../../../services/v2/admin/file-probe.js";

export async function adminFileProbeList(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseQuery(fileProbeListQuerySchema, req, res);
  if (!query) return;

  try {
    success(
      res,
      await listFileProbeAdmin({
        page: query.page,
        pageSize: query.pageSize,
        status: query.status,
        search: query.search,
        driveId: query.driveId,
      }),
    );
  } catch (error) {
    log.error(error, "获取编码探测列表失败");
    serverError(res);
  }
}
