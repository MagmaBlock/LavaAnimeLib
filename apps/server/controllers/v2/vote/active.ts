import type { Request, Response } from "express";
import success from "../../../common/response/success.js";
import { getActiveVotePoll } from "../../../services/v2/vote/public.js";
import { handleVoteError } from "./handle-error.js";

export async function getActiveVote(req: Request, res: Response): Promise<void> {
  try {
    const data = await getActiveVotePoll(req.user?.id);
    success(res, data);
  } catch (error) {
    handleVoteError(res, error);
  }
}
