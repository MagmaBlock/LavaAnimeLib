import type { Request, Response } from "express";
import { getFollowFeed as getFollowFeedService } from "../../../../services/v2/anime/follow-feed.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";

export async function getFollowFeed(req: Request, res: Response): Promise<void> {
  try {
    const data = await getFollowFeedService({
      userID: req.user?.id ?? null,
    });
    return success(res, data);
  } catch (error) {
    log.error(error);
    return serverError(res);
  }
}