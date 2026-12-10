import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { verifyEmailConfirmBodySchema } from "../../../../schemas/v2/user/email.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "./respond-error.js";
import { verifyCurrentEmail } from "../../../../services/v2/user/email-auth.js";

export async function confirmVerifyEmail(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(verifyEmailConfirmBodySchema, req, res);
  if (!body) return;

  try {
    const user = await verifyCurrentEmail({
      user: req.user as User,
      code: body.code,
    });
    success(res, { email: user.email, email_verified: 1 }, "邮箱验证成功");
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
