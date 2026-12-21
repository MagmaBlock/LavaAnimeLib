import type { Response } from "express";
import { VoteServiceError } from "../../../services/v2/vote/errors.js";
import badRequest from "../../../common/response/bad-request.js";
import notFound from "../../../common/response/not-found.js";
import conflict from "../../../common/response/conflict.js";
import forbidden from "../../../common/response/forbidden.js";
import unauthorized from "../../../common/response/unauthorized.js";
import serviceUnavailable from "../../../common/response/service-unavailable.js";
import serverError from "../../../common/response/server-error.js";
import { log } from "../../../common/tools/logger.js";

export function handleVoteError(res: Response, error: unknown): void {
  if (error instanceof VoteServiceError) {
    if (error.status === 400) return badRequest(res, error.message);
    if (error.status === 401) return unauthorized(res, error.message);
    if (error.status === 403) return forbidden(res, error.message);
    if (error.status === 404) return notFound(res, error.message);
    if (error.status === 409) return conflict(res, error.message);
    if (error.status === 503) return serviceUnavailable(res, error.message);
  }
  log.error(error);
  return serverError(res);
}
