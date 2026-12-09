import type { Request, Response, NextFunction } from "express";
import config from "../../common/env.js";

const DEFAULT_ALLOW_HEADERS =
  "Origin, X-Requested-With, Content-Type, Accept, Authorization";
const DEFAULT_ALLOW_METHODS = "GET, POST, OPTIONS, DELETE, PUT";

export default function configHeaders(req: Request, res: Response, next: NextFunction) {
  const allowedOrigins = config.cors.allowedOrigins;
  const wildcard = allowedOrigins.includes("*");
  const requestOrigin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;

  if (wildcard) {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": DEFAULT_ALLOW_HEADERS,
      "Access-Control-Allow-Methods": DEFAULT_ALLOW_METHODS,
      "Access-Control-Max-Age": "3600",
    });
  } else if (requestOrigin && allowedOrigins.includes(requestOrigin.toLowerCase().replace(/\/+$/, ""))) {
    res.set({
      "Access-Control-Allow-Origin": requestOrigin,
      Vary: "Origin",
      "Access-Control-Allow-Headers": DEFAULT_ALLOW_HEADERS,
      "Access-Control-Allow-Methods": DEFAULT_ALLOW_METHODS,
      "Access-Control-Max-Age": "3600",
    });
  }

  if (req.method === "OPTIONS") return res.status(200).end();

  next();
}
