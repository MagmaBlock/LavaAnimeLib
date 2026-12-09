import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { libraryRulesBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  getAnimeLibraryRules,
  updateAnimeLibraryRules,
} from "../../../../services/v2/anime/library-rules.js";

export async function adminAnimeLibraryRulesGet(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    success(res, await getAnimeLibraryRules());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}

export async function adminAnimeLibraryRulesUpdate(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(libraryRulesBodySchema, req, res);
  if (!body) return;

  try {
    success(res, await updateAnimeLibraryRules(body), "规则已保存");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("排除范围格式无效")) {
      badRequest(res, error.message);
      return;
    }
    log.error(error);
    serverError(res);
  }
}
