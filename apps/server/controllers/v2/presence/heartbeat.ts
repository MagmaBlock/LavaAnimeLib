import type { Request, Response } from "express";
import { parseBody } from "../../../common/tools/parse-request.js";
import success from "../../../common/response/success.js";
import { presenceHeartbeatBodySchema } from "../../../schemas/v2/presence/heartbeat.js";
import { touchPresence } from "../../../services/v2/presence/store.js";

/**
 * 在线心跳。公开接口：带 token 记为登录用户，不带 token 记为游客。
 * 只写内存，永远返回 200（token 过期也不报 401，避免前端被踢去登录页）。
 */
export function presenceHeartbeat(req: Request, res: Response): void {
  const body = parseBody(presenceHeartbeatBodySchema, req, res);
  if (!body) return;

  touchPresence({
    sessionId: body.sessionId,
    deviceId: body.deviceId,
    userID: req.user?.id ?? null,
    ip: req.ip || "",
    page: body.page
      ? {
          path: body.page.path,
          animeId: body.page.animeId ?? null,
          episode: body.page.episode ?? null,
        }
      : undefined,
    playback: body.playback
      ? {
          animeId: body.playback.animeId,
          episode: body.playback.episode ?? null,
          fileName: body.playback.fileName ?? null,
          currentTime: body.playback.currentTime ?? null,
          duration: body.playback.duration ?? null,
          playing: body.playback.playing,
        }
      : null,
  });

  return success(res);
}
