import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { updateVoteOptionBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { updateVoteOption } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function updateVoteOptionController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(updateVoteOptionBodySchema, req, res);
  if (!body) return;
  try {
    const data = await updateVoteOption(body);
    success(res, data, "候选信息已更新");
  } catch (error) {
    handleVoteError(res, error);
  }
}
