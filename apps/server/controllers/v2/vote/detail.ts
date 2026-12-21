import type { Request, Response } from "express";
import { parseQuery } from "../../../common/tools/parse-request.js";
import { voteDetailQuerySchema } from "../../../schemas/v2/vote/index.js";
import success from "../../../common/response/success.js";
import { getPublicVoteDetail } from "../../../services/v2/vote/public.js";
import { handleVoteError } from "./handle-error.js";

export async function getVoteDetail(req: Request, res: Response): Promise<void> {
  const query = parseQuery(voteDetailQuerySchema, req, res);
  if (!query) return;
  try {
    const data = await getPublicVoteDetail(query.id, req.user?.id, {
      preview: query.preview !== undefined,
      isAdmin: Boolean(req.user?.data?.permission?.admin),
    });
    success(res, data);
  } catch (error) {
    handleVoteError(res, error);
  }
}
