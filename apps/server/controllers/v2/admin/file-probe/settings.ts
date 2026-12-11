import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { fileProbeSettingsBodySchema } from "../../../../schemas/v2/admin/file-probe.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  getFileProbeSettings,
  updateFileProbeSettings,
} from "../../../../services/v2/anime/file-probe-settings.js";

export async function getFileProbeAdminSettings(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    success(res, await getFileProbeSettings());
  } catch (error) {
    log.error(error, "获取编码探测设置失败");
    serverError(res);
  }
}

export async function updateFileProbeAdminSettings(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(fileProbeSettingsBodySchema, req, res);
  if (!body) return;

  try {
    success(res, await updateFileProbeSettings(body), "保存成功");
  } catch (error) {
    log.error(error, "保存编码探测设置失败");
    serverError(res);
  }
}
