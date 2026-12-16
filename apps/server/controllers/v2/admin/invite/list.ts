import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { adminInviteListQuerySchema } from "../../../../schemas/v2/admin/invite/list.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { listAdminInviteCodes } from "../../../../services/v2/admin/invite.js";

export async function listAdminInviteCodesController(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseQuery(adminInviteListQuerySchema, req, res);
  if (!query) return;

  try {
    const data = await listAdminInviteCodes(query);
    success(res, data);
  } catch (error) {
    log.error(error, "获取邀请码列表失败");
    serverError(res);
  }
}
