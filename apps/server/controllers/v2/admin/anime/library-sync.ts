import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { librarySyncBodySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  applyLibrarySyncSelection,
  LibrarySyncRejectedError,
} from "../../../../services/v2/anime/library-sync.js";
import { requireLibraryScanPreview } from "../../../../services/v2/anime/library-scan.js";

export async function adminAnimeLibrarySync(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(librarySyncBodySchema, req, res);
  if (!body) return;

  try {
    const preview = await requireLibraryScanPreview(body.jobId);
    const result = await applyLibrarySyncSelection(
      preview,
      body.selection,
      req.user!.id,
    );
    success(
      res,
      result,
      `执行完成：新增 ${result.inserted}，恢复 ${result.restored}，标记缺失 ${result.markedMissing}，改名 ${result.renamed}`,
    );
  } catch (error) {
    if (error instanceof LibrarySyncRejectedError) {
      badRequest(res, error.message);
      return;
    }
    log.error(error);
    serverError(res);
  }
}
