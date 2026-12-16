import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { updateInvitePolicyBodySchema } from "../../../../schemas/v2/admin/invite/settings.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  getInvitePolicy,
  InvitePolicyError,
  updateInvitePolicy,
} from "../../../../services/v2/user/invite-policy.js";

export async function getInviteSettingsController(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    success(res, await getInvitePolicy());
  } catch (error) {
    log.error(error, "获取用户邀请规则失败");
    serverError(res);
  }
}

export async function updateInviteSettingsController(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(updateInvitePolicyBodySchema, req, res);
  if (!body) return;

  try {
    const policy = await updateInvitePolicy(body);
    success(res, policy, "保存成功");
  } catch (error) {
    if (error instanceof InvitePolicyError) {
      return badRequest(res, error.message);
    }
    log.error(error, "保存用户邀请规则失败");
    serverError(res);
  }
}
