import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { sendPasswordResetBodySchema } from "../../../../schemas/v2/user/email.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "../email/respond-error.js";
import { EMAIL_CODE_POLICY } from "../../../../services/v2/user/email-code.js";
import { sendPublicEmailCode } from "../../../../services/v2/user/email-auth.js";

export async function sendPasswordResetCode(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(sendPasswordResetBodySchema, req, res);
  if (!body) return;

  try {
    await sendPublicEmailCode({
      email: body.email,
      purpose: "reset_password",
      requestIp: req.ip,
    });
    success(
      res,
      { retryAfter: EMAIL_CODE_POLICY.resendSeconds },
      "验证码已发送，请注意查收"
    );
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
