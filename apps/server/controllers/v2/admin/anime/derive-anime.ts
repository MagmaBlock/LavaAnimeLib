import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { deriveAnimeBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { parseAnimeDirectory } from "../../../../common/tools/anime-identity.js";

export async function deriveAnimeController(req: Request, res: Response): Promise<void> {
  const body = parseBody(deriveAnimeBodySchema, req, res);
  if (!body) return;

  try {
    const parsed = parseAnimeDirectory(body.path);
    if (!parsed) {
      return badRequest(
        res,
        "目录路径格式应为 /年/分类/番剧名+末尾数字，例如 /2026年/7月夏/番剧名 123456",
      );
    }
    success(res, parsed);
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
