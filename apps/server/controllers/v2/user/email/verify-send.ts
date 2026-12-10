import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "./respond-error.js";
import { EMAIL_CODE_POLICY } from "../../../../services/v2/user/email-code.js";
import { sendVerifyEmailCode } from "../../../../services/v2/user/email-auth.js";

export async function sendVerifyEmailCodeController(
  req: Request,
  res: Response
): Promise<void> {
  try {
    await sendVerifyEmailCode({
      user: req.user as User,
      requestIp: req.ip,
    });
    success(
      res,
      { retryAfter: EMAIL_CODE_POLICY.resendSeconds },
      "验证码已发送到当前邮箱"
    );
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
