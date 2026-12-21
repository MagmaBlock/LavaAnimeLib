import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { adminVoteDetailQuerySchema } from "../../../../schemas/v2/admin/vote.js";
import success from "../../../../common/response/success.js";
import { getAdminVoteDetail } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function getAdminVoteDetailController(req: Request, res: Response): Promise<void> {
  const query = parseQuery(adminVoteDetailQuerySchema, req, res);
  if (!query) return;
  try {
    const data = await getAdminVoteDetail(query.id);
    success(res, data);
  } catch (error) {
    handleVoteError(res, error);
  }
}
