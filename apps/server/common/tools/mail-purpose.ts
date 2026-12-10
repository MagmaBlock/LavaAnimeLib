/** 邮箱验证码的用途。每种用途独立计数、独立消费，互相不可串用。 */
export const EMAIL_CODE_PURPOSES = [
  "login",
  "reset_password",
  "verify_email",
  "change_email_old",
  "change_email_new",
] as const;

export type EmailCodePurpose = (typeof EMAIL_CODE_PURPOSES)[number];

export const EMAIL_CODE_PURPOSE_LABELS: Record<EmailCodePurpose, string> = {
  login: "登录",
  reset_password: "重置密码",
  verify_email: "验证邮箱",
  change_email_old: "换绑邮箱（原邮箱确认）",
  change_email_new: "换绑邮箱（新邮箱确认）",
};

/** 登录、找回密码这类无需登录的用途，只允许这两个值从公开接口传入。 */
export const PUBLIC_EMAIL_CODE_PURPOSES = ["login", "reset_password"] as const;
