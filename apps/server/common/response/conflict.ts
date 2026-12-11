import type { Response } from "express";

export default function conflict(res: Response, message = "Conflict 资源冲突") {
  if (!res) throw new Error("No res provide");
  res.status(409).send({ code: 409, message });
}
