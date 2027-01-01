import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import {
  testDanmakuSettingsBodySchema,
  updateDanmakuSettingsBodySchema,
} from "../../../../schemas/v2/admin/danmaku.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { DanmakuBaseUrlError } from "../../../../common/tools/danmaku.js";
import {
  getDanmakuSettingsView,
  testDanmakuSettings,
  updateDanmakuSettings,
} from "../../../../services/v2/anime/danmaku-settings.js";

export async function getDanmakuSettingsController(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    success(res, await getDanmakuSettingsView());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}

export async function updateDanmakuSettingsController(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(updateDanmakuSettingsBodySchema, req, res);
  if (!body) return;

  try {
    const settings = await updateDanmakuSettings(body);
    success(res, settings, "保存成功");
  } catch (error) {
    if (error instanceof DanmakuBaseUrlError) {
      badRequest(res, error.message);
      return;
    }
    log.error(error);
    serverError(res);
  }
}

export async function testDanmakuSettingsController(
  req: Request,
  res: Response,
): Promise<void> {
  const body = parseBody(testDanmakuSettingsBodySchema, req, res);
  if (!body) return;

  try {
    const result = await testDanmakuSettings(body);
    success(res, result);
  } catch (error) {
    if (error instanceof DanmakuBaseUrlError) {
      badRequest(res, error.message);
      return;
    }
    log.error(error);
    serverError(res);
  }
}
