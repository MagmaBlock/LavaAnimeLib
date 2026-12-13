import type { Request, Response, NextFunction } from "express";
import { log } from "../../common/tools/logger.js";

/**
 * 心跳类接口每 30s 一次，逐条打 info 会把日志刷爆，直接跳过。
 */
const SILENT_PATHS = new Set(["/v2/presence/heartbeat", "/v2/presence/leave"]);

export function requestStartRecorder(req: Request, res: Response, next: NextFunction): void {
  req.queryStart = new Date();
  next();
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  if (SILENT_PATHS.has(req.path)) return next();

  const ref = req.get("Referer") || "无 Referer";

  res.once("finish", () => {
    log.info({
      ip: req.ip,
      user: req.user?.name || "访客",
      method: req.method,
      url: decodeURIComponent(req.originalUrl),
      referer: ref,
      durationMs: new Date().getTime() - (req.queryStart?.getTime() ?? 0),
    });
  });

  next();
}
