import type { Request, Response } from "express";
import success from "../../../../common/response/success.js";
import { getAdminVoteList } from "../../../../services/v2/admin/vote.js";
import { handleVoteError } from "../../vote/handle-error.js";

export async function listAdminVotes(_req: Request, res: Response): Promise<void> {
  try {
    const data = await getAdminVoteList();
    success(res, data);
  } catch (error) {
    handleVoteError(res, error);
  }
}
