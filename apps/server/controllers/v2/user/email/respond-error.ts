import type { Response } from "express";
import { log } from "../../../../common/tools/logger.js";
import badRequest from "../../../../common/response/bad-request.js";
import serverError from "../../../../common/response/server-error.js";
import serviceUnavailable from "../../../../common/response/service-unavailable.js";
import tooManyRequests from "../../../../common/response/too-many-requests.js";
import {
  EmailAuthError,
} from "../../../../services/v2/user/email-auth.js";
import {
  EmailCodeRateLimitError,
  EmailCodeVerifyError,
} from "../../../../services/v2/user/email-code.js";
import {
  MailNotConfiguredError,
  MailSendError,
} from "../../../../services/v2/system/mailer.js";

/**
 * 邮箱相关接口的统一错误映射：
 * 验证码/业务错误给用户看，SMTP 细节只进日志，避免把服务器配置泄露给普通访客。
 */
export function respondEmailAuthError(res: Response, error: unknown): void {
  if (error instanceof EmailCodeRateLimitError) {
    return tooManyRequests(res, error.message, error.retryAfter);
  }
  if (error instanceof EmailCodeVerifyError) {
    return badRequest(res, error.message);
  }
  if (error instanceof EmailAuthError) {
    return badRequest(res, error.message);
  }
  if (error instanceof MailNotConfiguredError) {
    return serviceUnavailable(res, error.message);
  }
  if (error instanceof MailSendError) {
    log.error(
      { code: error.code, responseCode: error.responseCode },
      "验证码邮件发送失败"
    );
    return serviceUnavailable(res, "验证码邮件发送失败，请稍后再试");
  }
  log.error(error);
  return serverError(res);
}
