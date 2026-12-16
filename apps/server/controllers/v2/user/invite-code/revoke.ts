import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { revokeInviteCodeBodySchema } from "../../../../schemas/v2/user/invite-code/revoke.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  InviteActionError,
  revokeUserInviteCode,
} from "../../../../services/v2/user/invite-code.js";

export async function revokeUserInviteCodeController(
  req: Request,
  res: Response,
): Promise<void> {
  const user = req.user as User;
  const body = parseBody(revokeInviteCodeBodySchema, req, res);
  if (!body) return;

  try {
    await revokeUserInviteCode(user.id, body.code);
    success(res, undefined, "邀请码已撤销");
  } catch (error) {
    if (error instanceof InviteActionError) {
      return badRequest(res, error.message);
    }
    log.error(error, "撤销邀请码失败");
    return serverError(res);
  }
}
