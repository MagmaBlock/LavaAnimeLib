import { z } from "zod";

/** 与 /v2/user/changepassword 保持同一套密码规则。 */
export const accountPasswordSchema = z
  .string()
  .min(7, "密码至少 7 位")
  .max(64, "密码最多 64 位")
  .regex(/[a-zA-Z]/, "密码至少包含字母");

export const emailAddressSchema = z
  .string()
  .trim()
  .min(1, "请输入邮箱")
  .max(100, "邮箱过长")
  .email("邮箱不合法");

export const emailCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "验证码应为 6 位数字");

/** 公开发码接口只允许这两种用途，避免拿登录态之外的入口给任意邮箱发码。 */
export const publicEmailCodePurposes = ["login", "reset_password"] as const;

export const sendEmailCodeBodySchema = z.object({
  email: emailAddressSchema,
  purpose: z.enum(publicEmailCodePurposes, { message: "不支持的验证码用途" }),
});

export const emailLoginBodySchema = z.object({
  email: emailAddressSchema,
  code: emailCodeSchema,
});

export const sendPasswordResetBodySchema = z.object({
  email: emailAddressSchema,
});

export const confirmPasswordResetBodySchema = z.object({
  email: emailAddressSchema,
  code: emailCodeSchema,
  password: accountPasswordSchema,
});

export const verifyEmailConfirmBodySchema = z.object({
  code: emailCodeSchema,
});

export const requestEmailChangeBodySchema = z.object({
  targetEmail: emailAddressSchema,
  password: z.string().max(64).optional(),
});

export const verifyOldEmailBodySchema = z.object({
  targetEmail: emailAddressSchema,
  code: emailCodeSchema,
});

export const confirmEmailChangeBodySchema = z.object({
  targetEmail: emailAddressSchema,
  code: emailCodeSchema,
});
