import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { removeVoteOptionBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { removeVoteOption } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function removeVoteOptionController(req: Request, res: Response): Promise<void> {
  const body = parseBody(removeVoteOptionBodySchema, req, res);
  if (!body) return;
  try {
    const data = await removeVoteOption(body.pollId, body.optionId, body.force === true);
    success(res, data, "已移除候选番");
  } catch (error) {
    handleVoteError(res, error);
  }
}
