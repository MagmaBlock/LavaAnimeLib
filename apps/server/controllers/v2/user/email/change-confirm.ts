import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { confirmEmailChangeBodySchema } from "../../../../schemas/v2/user/email.js";
import success from "../../../../common/response/success.js";
import { respondEmailAuthError } from "./respond-error.js";
import { confirmEmailChange } from "../../../../services/v2/user/email-auth.js";

export async function confirmEmailChangeController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(confirmEmailChangeBodySchema, req, res);
  if (!body) return;

  try {
    const result = await confirmEmailChange({
      user: req.user as User,
      targetEmail: body.targetEmail,
      code: body.code,
    });
    success(res, result, "邮箱换绑成功");
  } catch (error) {
    respondEmailAuthError(res, error);
  }
}
