import type { Request, Response } from "express";
import success from "../../../common/response/success.js";
import serverError from "../../../common/response/server-error.js";
import { log } from "../../../common/tools/logger.js";
import { getMailStatus } from "../../../services/v2/user/email-auth.js";

/** 公开的邮件能力探测：前端据此决定是否渲染邮箱验证码登录 / 找回密码入口。 */
export async function getMailStatusController(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    success(res, await getMailStatus());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
