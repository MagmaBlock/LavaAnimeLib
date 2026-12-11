import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { updateAnimeBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import conflict from "../../../../common/response/conflict.js";
import notFound from "../../../../common/response/not-found.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  AnimeConflictError,
  AnimeIdentityValidationError,
  updateAnime,
} from "../../../../services/v2/admin/anime.js";

export async function updateAnimeController(req: Request, res: Response): Promise<void> {
  const body = parseBody(updateAnimeBodySchema, req, res);
  if (!body) return;
  const { laID, ...patch } = body;
  try {
    const row = await updateAnime(laID, patch, req.user!.id);
    success(res, row, "更新成功");
  } catch (error) {
    if (error instanceof AnimeConflictError) {
      return conflict(res, error.message);
    }
    if (error instanceof AnimeIdentityValidationError) {
      return badRequest(res, error.message);
    }
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("不存在")) {
      log.error(error);
      return notFound(res, message);
    }
    log.error(error);
    serverError(res, message);
  }
}
