import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import success from "../../../../common/response/success.js";
import unauthorized from "../../../../common/response/unauthorized.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { getUserInviteOverview } from "../../../../services/v2/user/invite-code.js";

export async function getUserInviteCode(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    return unauthorized(res);
  }

  try {
    const overview = await getUserInviteOverview((req.user as User).id);
    success(res, overview);
  } catch (error) {
    log.error(error, "获取邀请信息失败");
    serverError(res);
  }
}
