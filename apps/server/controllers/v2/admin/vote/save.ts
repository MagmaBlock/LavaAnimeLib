import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { saveVotePollBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { saveVotePoll } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function saveVotePollController(req: Request, res: Response): Promise<void> {
  const body = parseBody(saveVotePollBodySchema, req, res);
  if (!body) return;
  try {
    const data = await saveVotePoll(body, req.user!.id);
    success(res, data, "保存成功");
  } catch (error) {
    handleVoteError(res, error);
  }
}
