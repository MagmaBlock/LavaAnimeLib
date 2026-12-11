import type { Request, Response } from "express";
import { parseBody } from "../../../../common/tools/parse-request.js";
import { testMailBodySchema } from "../../../../schemas/v2/admin/mail.js";
import success from "../../../../common/response/success.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import serviceUnavailable from "../../../../common/response/service-unavailable.js";
import { log } from "../../../../common/tools/logger.js";
import {
  applyMailSettingsInput,
  getMailSettings,
  recordMailTestResult,
  toAdminMailSettings,
} from "../../../../services/v2/system/mail-settings.js";
import {
  MailNotConfiguredError,
  MailSendError,
  sendMailWithSettings,
} from "../../../../services/v2/system/mailer.js";
import {
  buildTestMail,
  resolveSiteName,
} from "../../../../services/v2/system/mail-template.js";

/**
 * 发送测试邮件。允许带当前表单值（未保存也能测），密码为空时沿用已存密码。
 * 忽略 enabled 开关：管理员需要在启用前先验证连通性。
 */
export async function testMailController(
  req: Request,
  res: Response
): Promise<void> {
  const body = parseBody(testMailBodySchema, req, res);
  if (!body) return;

  const to = (body.to || req.user?.email || "").trim();
  if (!to) {
    return badRequest(res, "请填写测试收件邮箱");
  }

  try {
    const current = await getMailSettings();
    const settings = body.config
      ? applyMailSettingsInput(current, body.config)
      : current;
    const siteName = await resolveSiteName();

    await sendMailWithSettings({ to, ...buildTestMail(siteName) }, settings);

    const saved = await recordMailTestResult(true);
    success(
      res,
      { to, settings: toAdminMailSettings(saved) },
      "测试邮件已发送，请检查收件箱"
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "邮件发送失败";
    await recordMailTestResult(false, message).catch((recordError) =>
      log.error(recordError, "记录邮件测试结果失败")
    );

    if (error instanceof MailNotConfiguredError) {
      return badRequest(res, error.message);
    }
    if (error instanceof MailSendError) {
      return serviceUnavailable(res, message);
    }
    log.error(error);
    return serverError(res);
  }
}
