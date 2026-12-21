import type { Request, Response } from "express";
import { parseBody } from "../../../common/tools/parse-request.js";
import { voteSubmitBodySchema } from "../../../schemas/v2/vote/index.js";
import success from "../../../common/response/success.js";
import { submitVote } from "../../../services/v2/vote/submit.js";
import { handleVoteError } from "./handle-error.js";

export async function submitVoteController(req: Request, res: Response): Promise<void> {
  const body = parseBody(voteSubmitBodySchema, req, res);
  if (!body) return;
  try {
    const data = await submitVote(req.user!.id, body);
    success(res, data, "投票成功");
  } catch (error) {
    handleVoteError(res, error);
  }
}
