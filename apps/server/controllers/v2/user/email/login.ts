import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { emailLoginBodySchema } from "../../../../schemas/v2/user/email.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "./respond-error.js";
import { loginWithEmailCode } from "../../../../services/v2/user/email-auth.js";

export async function emailLogin(req: Request, res: Response): Promise<void> {
  const body = parseBody(emailLoginBodySchema, req, res);
  if (!body) return;

  try {
    const result = await loginWithEmailCode({
      email: body.email,
      code: body.code,
      requestIp: req.ip,
    });
    success(res, result, `登录成功, 欢迎回来, ${result.user.name}`);
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
