import type { Request, Response } from "express";
import { parseBody } from "../../../common/tools/parse-request.js";
import { userRegisterBodySchema } from "../../../schemas/v2/user/register.js";
import success from "../../../common/response/success.js";
import badRequest from "../../../common/response/bad-request.js";
import serverError from "../../../common/response/server-error.js";
import { getFormattedPassword } from "../../../services/v2/user/password.js";
import { registerUser, RegisterError } from "../../../services/v2/user/register.js";
import { log } from "../../../common/tools/logger.js";

export async function userRegister(req: Request, res: Response): Promise<void> {
  const body = parseBody(userRegisterBodySchema, req, res);
  if (!body) return;
  const { email, password, name, inviteCode } = body;

  try {
    const saltyPassword = getFormattedPassword(password);
    await registerUser({ email, password: saltyPassword, name, inviteCode });
    success(res, undefined, "注册成功");
  } catch (error) {
    if (error instanceof RegisterError) {
      return badRequest(res, error.message);
    }
    log.error(error);
    return serverError(res, "服务器错误，注册失败");
  }
}
