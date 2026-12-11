import type { Response } from "express";

export default function serviceUnavailable(
  res: Response,
  message = "服务暂不可用，请稍后再试"
) {
  if (!res) throw new Error("No res provide");
  res.status(503).send({ code: 503, message });
}
