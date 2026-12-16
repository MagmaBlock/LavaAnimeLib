import type { Request, Response } from "express";
import type { User } from "../../../../types/models.js";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { createInviteCodeBodySchema } from "../../../../schemas/v2/user/invite-code/new.js";
import success from "../../../../common/response/success.js";
import forbidden from "../../../../common/response/forbidden.js";
import badRequest from "../../../../common/response/bad-request.js";
import tooManyRequests from "../../../../common/response/too-many-requests.js";
import serverError from "../../../../common/response/server-error.js";
import {
  createInviteCodes,
  InviteActionError,
  InviteRateLimitError,
} from "../../../../services/v2/user/invite-code.js";
import { log } from "../../../../common/tools/logger.js";

export async function createUserInviteCode(req: Request, res: Response): Promise<void> {
  const actor = req.user as User;
  if (!actor) {
    return forbidden(res);
  }
  const body = parseBody(createInviteCodeBodySchema, req, res);
  if (!body) return;

  try {
    const codes = await createInviteCodes({
      actor: { id: actor.id, data: actor.data },
      amount: body.amount,
      expireDays: body.expireDays,
      expirationTime: body.expirationTime,
    });
    return success(res, codes);
  } catch (error) {
    if (error instanceof InviteRateLimitError) {
      return tooManyRequests(res, error.message, error.retryAfter);
    }
    if (error instanceof InviteActionError) {
      if (error.statusCode === 403) return forbidden(res, error.message);
      return badRequest(res, error.message);
    }
    log.error(error);
    return serverError(res);
  }
}
