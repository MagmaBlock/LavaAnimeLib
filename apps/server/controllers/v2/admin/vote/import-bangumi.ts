import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { importBangumiBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { importBangumiSeasonOptions } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function importBangumiController(req: Request, res: Response): Promise<void> {
  const body = parseBody(importBangumiBodySchema, req, res);
  if (!body) return;
  try {
    const data = await importBangumiSeasonOptions(
      body.pollId,
      body.year,
      body.month,
      body.autoHideNonJapanTvWeb
    );
    success(res, data, "导入完成");
  } catch (error) {
    handleVoteError(res, error);
  }
}
