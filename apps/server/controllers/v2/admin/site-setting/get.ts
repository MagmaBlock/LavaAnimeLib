import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { getSiteSettingQuerySchema } from "../../../../schemas/v2/site/setting.js";
import { getSiteSetting as getSiteSettingService } from "../../../../services/v2/site/setting.js";
import success from "../../../../common/response/success.js";
import notFound from "../../../../common/response/not-found.js";
import serverError from "../../../../common/response/server-error.js";
import forbidden from "../../../../common/response/forbidden.js";
import { log } from "../../../../common/tools/logger.js";
import { MAIL_SETTINGS_KEY } from "../../../../services/v2/system/mail-settings.js";

export async function getAdminSiteSetting(req: Request, res: Response): Promise<void> {
  const query = parseQuery(getSiteSettingQuerySchema, req, res);
  if (!query) return;
  const { key } = query;

  // SMTP 配置含明文密码，只能走 /v2/admin/mail/settings 的脱敏视图。
  // 设置表默认排序规则大小写不敏感，必须归一化后再判断，否则 MAIL_SMTP 也能读到明文
  if (key.trim().toLowerCase() === MAIL_SETTINGS_KEY) {
    return forbidden(res, "邮件服务配置请使用专用接口读取");
  }

  try {
    const result = await getSiteSettingService(key);
    if (result !== null) {
      return success(res, result);
    } else {
      return notFound(res);
    }
  } catch (error) {
    log.error(error);
    return serverError(res);
  }
}
