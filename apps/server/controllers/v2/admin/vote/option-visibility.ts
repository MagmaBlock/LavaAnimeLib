import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { setOptionVisibilityBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { setOptionsVisibility } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function setOptionVisibilityController(req: Request, res: Response): Promise<void> {
  const body = parseBody(setOptionVisibilityBodySchema, req, res);
  if (!body) return;
  try {
    const data = await setOptionsVisibility(body.pollId, body.optionIds, body.hidden);
    success(res, data, body.hidden ? "已隐藏" : "已显示");
  } catch (error) {
    handleVoteError(res, error);
  }
}
