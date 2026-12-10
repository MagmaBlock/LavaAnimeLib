import type { Response } from "express";

export default function tooManyRequests(
  res: Response,
  message = "请求过于频繁，请稍后再试",
  retryAfter?: number
) {
  if (!res) throw new Error("No res provide");
  if (retryAfter === undefined) {
    res.status(429).send({ code: 429, message });
  } else {
    res.status(429).send({ code: 429, message, data: { retryAfter } });
  }
}
