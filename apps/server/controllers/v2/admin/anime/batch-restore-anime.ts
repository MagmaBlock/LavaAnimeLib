import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { batchRestoreAnimeBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { restoreAnimeBatch } from "../../../../services/v2/admin/anime.js";

export async function batchRestoreAnimeController(req: Request, res: Response): Promise<void> {
  const body = parseBody(batchRestoreAnimeBodySchema, req, res);
  if (!body) return;

  try {
    const result = await restoreAnimeBatch(body.laIDs, req.user!.id);
    success(
      res,
      result,
      `批量恢复完成：恢复 ${result.restored.length}，不存在 ${result.missing.length}，无需恢复 ${result.unchanged.length}`,
    );
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
