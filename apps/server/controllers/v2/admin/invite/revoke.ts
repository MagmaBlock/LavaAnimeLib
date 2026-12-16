import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { revokeInviteCodesBodySchema } from "../../../../schemas/v2/admin/invite/revoke.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { revokeInviteCodesByAdmin } from "../../../../services/v2/admin/invite.js";

export async function revokeInviteCodesController(
  req: Request,
  res: Response,
): Promise<void> {
  const admin = req.user as User;
  const body = parseBody(revokeInviteCodesBodySchema, req, res);
  if (!body) return;

  try {
    const result = await revokeInviteCodesByAdmin(admin.id, body.codes);
    success(res, result, `已撤销 ${result.revoked} 个，跳过 ${result.skipped} 个`);
  } catch (error) {
    log.error(error, "批量撤销邀请码失败");
    serverError(res);
  }
}
