import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { animeIdBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import notFound from "../../../../common/response/not-found.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { setAnimeDeleted } from "../../../../services/v2/admin/anime.js";

export async function deleteAnimeController(req: Request, res: Response): Promise<void> {
  const body = parseBody(animeIdBodySchema, req, res);
  if (!body) return;

  try {
    const row = await setAnimeDeleted(body.laID, 1, req.user!.id);
    success(res, row, "已移入回收站");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("不存在")) return notFound(res, message);
    log.error(error);
    serverError(res);
  }
}
