import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { updateMailSettingsBodySchema } from "../../../../schemas/v2/admin/mail.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import {
  getMailSettings,
  toAdminMailSettings,
  updateMailSettings,
} from "../../../../services/v2/system/mail-settings.js";

export async function getMailSettingsController(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    success(res, toAdminMailSettings(await getMailSettings()));
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}

export async function updateMailSettingsController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(updateMailSettingsBodySchema, req, res);
  if (!body) return;

  try {
    const settings = await updateMailSettings(body);
    success(res, toAdminMailSettings(settings), "保存成功");
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
