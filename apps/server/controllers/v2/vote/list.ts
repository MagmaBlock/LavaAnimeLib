import type { Request, Response } from "express";
import success from "../../../common/response/success.js";
import { listPublicVotes } from "../../../services/v2/vote/public.js";
import { handleVoteError } from "./handle-error.js";

export async function listVotes(_req: Request, res: Response): Promise<void> {
  try {
    const data = await listPublicVotes();
    success(res, data);
  } catch (error) {
    handleVoteError(res, error);
  }
}
