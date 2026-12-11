import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { createAnimeBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import conflict from "../../../../common/response/conflict.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  AnimeConflictError,
  AnimeIdentityValidationError,
  createAnime,
} from "../../../../services/v2/admin/anime.js";

export async function createAnimeController(req: Request, res: Response): Promise<void> {
  const body = parseBody(createAnimeBodySchema, req, res);
  if (!body) return;

  try {
    const result = await createAnime(body, req.user!.id);
    success(
      res,
      result,
      result.created ? "创建成功" : "番剧已存在，已返回既有条目",
    );
  } catch (error) {
    if (error instanceof AnimeConflictError) {
      return conflict(res, error.message);
    }
    if (error instanceof AnimeIdentityValidationError) {
      return badRequest(res, error.message);
    }
    log.error(error);
    serverError(res);
  }
}
