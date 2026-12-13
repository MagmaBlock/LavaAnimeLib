import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { presenceUsersQuerySchema } from "../../../../schemas/v2/presence/heartbeat.js";
import { getPresenceUserList } from "../../../../services/v2/presence/view.js";

export async function getPresenceUsersController(
  req: Request,
  res: Response
): Promise<void> {
  const query = parseQuery(presenceUsersQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await getPresenceUserList(query.limit));
  } catch (error) {
    log.error(error, "获取在线用户列表失败");
    return serverError(res);
  }
}
