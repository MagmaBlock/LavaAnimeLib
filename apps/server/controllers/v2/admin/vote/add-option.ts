import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { addVoteOptionBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { addBangumiOption } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function addVoteOptionController(req: Request, res: Response): Promise<void> {
  const body = parseBody(addVoteOptionBodySchema, req, res);
  if (!body) return;
  try {
    const data = await addBangumiOption(body.pollId, body.bgmid);
    success(res, data, data.existed ? "已刷新候选番信息" : "已添加候选番");
  } catch (error) {
    handleVoteError(res, error);
  }
}
