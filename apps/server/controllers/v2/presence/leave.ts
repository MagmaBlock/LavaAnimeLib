import type { Request, Response } from "express";
import { parseBody } from "../../../common/tools/parse-request.js";
import success from "../../../common/response/success.js";
import { presenceLeaveBodySchema } from "../../../schemas/v2/presence/heartbeat.js";
import { removePresence } from "../../../services/v2/presence/store.js";

/** 页面关闭时的主动下线。游客会话或本人会话才会被删除。 */
export function presenceLeave(req: Request, res: Response): void {
  const body = parseBody(presenceLeaveBodySchema, req, res);
  if (!body) return;

  removePresence(body.sessionId, req.user?.id ?? null);
  return success(res);
}
