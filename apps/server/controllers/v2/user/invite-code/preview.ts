import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { previewInviteCodeQuerySchema } from "../../../../schemas/v2/user/invite-code/preview.js";
import success from "../../../../common/response/success.js";
import tooManyRequests from "../../../../common/response/too-many-requests.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  InviteRateLimitError,
  previewInviteCode,
} from "../../../../services/v2/user/invite-code.js";

export async function previewUserInviteCode(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseQuery(previewInviteCodeQuerySchema, req, res);
  if (!query) return;

  try {
    const result = await previewInviteCode(query.code, req.ip);
    return success(res, result);
  } catch (error) {
    if (error instanceof InviteRateLimitError) {
      return tooManyRequests(res, error.message, error.retryAfter);
    }
    log.error(error, "预览邀请码失败");
    return serverError(res);
  }
}
