import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { requestEmailChangeBodySchema } from "../../../../schemas/v2/user/email.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "./respond-error.js";
import { resendNewEmailCode } from "../../../../services/v2/user/email-auth.js";

export async function resendNewEmailCodeController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(requestEmailChangeBodySchema, req, res);
  if (!body) return;

  try {
    const result = await resendNewEmailCode({
      user: req.user as User,
      targetEmail: body.targetEmail,
      password: body.password,
      requestIp: req.ip,
    });
    success(res, result, "验证码已重新发送到新邮箱");
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
