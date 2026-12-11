import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { confirmPasswordResetBodySchema } from "../../../../schemas/v2/user/email.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "../email/respond-error.js";
import { resetPasswordWithCode } from "../../../../services/v2/user/email-auth.js";

export async function confirmPasswordReset(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(confirmPasswordResetBodySchema, req, res);
  if (!body) return;

  try {
    const result = await resetPasswordWithCode({
      email: body.email,
      code: body.code,
      password: body.password,
      requestIp: req.ip,
    });
    success(res, result, "密码已重置，已自动登录并退出其他设备");
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
