import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { deleteVotePollBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { deleteVotePoll } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function deleteVotePollController(req: Request, res: Response): Promise<void> {
  const body = parseBody(deleteVotePollBodySchema, req, res);
  if (!body) return;
  try {
    const data = await deleteVotePoll(body.id);
    success(res, data, "删除成功");
  } catch (error) {
    handleVoteError(res, error);
  }
}
