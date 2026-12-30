import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { updateDanmakuSettingsBodySchema } from "../../../../schemas/v2/admin/danmaku.js";
import {
  getDanmakuSettingsView,
  testDanmakuSettings,
  updateDanmakuSettings,
} from "../../../../services/v2/anime/danmaku-settings.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";

/** 弹幕源设置：AppId / AppSecret / 上游地址 */
export async function getDanmakuSettingsController(_req: Request, res: Response): Promise<void> {
  try {
    success(res, await getDanmakuSettingsView());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}

export async function updateDanmakuSettingsController(req: Request, res: Response): Promise<void> {
  const body = parseBody(updateDanmakuSettingsBodySchema, req, res);
  if (!body) return;
  try {
    success(res, await updateDanmakuSettings(body));
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}

/** 用一次真实上游搜索验证凭证是否可用 */
export async function testDanmakuSettingsController(_req: Request, res: Response): Promise<void> {
  try {
    success(res, await testDanmakuSettings());
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
