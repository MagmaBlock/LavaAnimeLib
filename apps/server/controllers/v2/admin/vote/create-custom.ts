import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { createCustomVoteOptionBodySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { createCustomVoteOption } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function createCustomVoteOptionController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(createCustomVoteOptionBodySchema, req, res);
  if (!body) return;
  try {
    const data = await createCustomVoteOption(body);
    success(res, data, "已添加自定义作品");
  } catch (error) {
    handleVoteError(res, error);
  }
}
