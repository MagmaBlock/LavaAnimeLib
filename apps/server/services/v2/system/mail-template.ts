import {
  EMAIL_CODE_PURPOSE_LABELS,
  type EmailCodePurpose,
} from "../../../common/tools/mail-purpose.js";
import { getSiteSetting } from "../site/setting.js";

export interface CodeMailContent {
  subject: string;
  text: string;
  html: string;
}

export interface CodeMailInput {
  code: string;
  purpose: EmailCodePurpose;
  siteName?: string;
  ttlMinutes?: number;
}

const FALLBACK_SITE_NAME = "熔岩番剧库";

/** 邮件里展示的站点名：与前端 app.vue 读同一个 siteInfo 设置。 */
export async function resolveSiteName(): Promise<string> {
  try {
    const info = (await getSiteSetting("siteInfo")) as { name?: unknown } | null;
    if (info && typeof info.name === "string" && info.name.trim()) {
      return info.name.trim();
    }
  } catch {
    /* 站点信息读失败不能阻断发信，回退默认名 */
  }
  return FALLBACK_SITE_NAME;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 验证码邮件正文。纯函数，方便单测；不读数据库、不发网络请求。
 * HTML 全部用内联样式：邮件客户端普遍不支持外链 / <style>。
 */
export function buildCodeMail(input: CodeMailInput): CodeMailContent {
  const siteName = (input.siteName || FALLBACK_SITE_NAME).trim();
  const ttlMinutes = input.ttlMinutes ?? 10;
  const purposeLabel = EMAIL_CODE_PURPOSE_LABELS[input.purpose];
  const safeSiteName = escapeHtml(siteName);

  const subject = `【${siteName}】${purposeLabel}验证码`;

  const text = [
    `你正在${purposeLabel}，验证码：`,
    "",
    `  ${input.code}`,
    "",
    `验证码 ${ttlMinutes} 分钟内有效，仅可使用一次。`,
    "如果不是你本人操作，请忽略这封邮件，你的账号不会有任何变化。",
    "请勿将验证码转发给任何人。",
    "",
    `—— ${siteName}`,
  ].join("\n");

  const html = `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:24px 12px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;">
      <tr>
        <td style="padding:28px 28px 8px 28px;">
          <div style="font-size:16px;font-weight:600;color:#111827;">${safeSiteName}</div>
          <div style="margin-top:6px;font-size:13px;color:#6b7280;">你正在${escapeHtml(purposeLabel)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 28px 0 28px;">
          <div style="background:#f4f5f7;border-radius:10px;padding:20px 16px;text-align:center;">
            <div style="font-size:12px;color:#6b7280;letter-spacing:1px;">验证码</div>
            <div style="margin-top:8px;font-size:34px;line-height:1.2;font-weight:700;letter-spacing:8px;color:#111827;font-family:'SF Mono',Menlo,Consolas,monospace;">${escapeHtml(input.code)}</div>
            <div style="margin-top:10px;font-size:12px;color:#9ca3af;">${ttlMinutes} 分钟内有效，仅可使用一次</div>
          </div>
        </td>
      </tr>
      <tr>
        <td style="padding:18px 28px 28px 28px;">
          <div style="font-size:12px;line-height:1.8;color:#6b7280;">
            如果不是你本人操作，请忽略这封邮件，你的账号不会有任何变化。<br />
            请勿将验证码转发给任何人。
          </div>
          <div style="margin-top:18px;padding-top:14px;border-top:1px solid #eceef1;font-size:12px;color:#9ca3af;">
            —— ${safeSiteName}
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

/** 后台「发送测试邮件」用的短邮件，不包含验证码。 */
export function buildTestMail(siteName: string): CodeMailContent {
  const safeSiteName = escapeHtml(siteName);
  const subject = `【${siteName}】邮件服务测试`;
  const text = [
    "这是一封来自熔岩番剧库管理后台的测试邮件。",
    "",
    "收到这封邮件说明 SMTP 配置可用，邮箱验证码登录、找回密码等功能可以正常工作。",
    "如果这封邮件进了垃圾箱，请检查发信域名的 SPF / DKIM / DMARC 配置。",
    "",
    `—— ${siteName}`,
  ].join("\n");

  const html = `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:24px 12px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;">
      <tr>
        <td style="padding:28px;">
          <div style="font-size:16px;font-weight:600;color:#111827;">${safeSiteName}</div>
          <div style="margin-top:12px;font-size:14px;line-height:1.8;color:#374151;">
            这是一封来自管理后台的测试邮件。收到它说明 SMTP 配置可用，邮箱验证码登录、找回密码等功能可以正常工作。
          </div>
          <div style="margin-top:14px;font-size:12px;line-height:1.8;color:#6b7280;">
            如果这封邮件进了垃圾箱，请检查发信域名的 SPF / DKIM / DMARC 配置。
          </div>
          <div style="margin-top:18px;padding-top:14px;border-top:1px solid #eceef1;font-size:12px;color:#9ca3af;">
            —— ${safeSiteName}
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}
