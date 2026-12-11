import { z } from "zod";

const hostSchema = z
  .string()
  .trim()
  .max(255, "SMTP 主机过长")
  .refine((value) => value === "" || !/[\s/]/.test(value), {
    message: "SMTP 主机只填域名或 IP，不要带协议前缀",
  });

const mailAddressSchema = z.union([z.literal(""), z.string().email("邮箱地址不合法")]);

export const updateMailSettingsBodySchema = z.object({
  enabled: z.boolean().optional(),
  host: hostSchema.optional(),
  port: z.number().int().min(1).max(65535).optional(),
  secure: z.boolean().optional(),
  requireTLS: z.boolean().optional(),
  user: z.string().trim().max(255).optional(),
  password: z.string().max(512).optional(),
  fromAddress: mailAddressSchema.optional(),
  fromName: z.string().trim().max(100).optional(),
  replyTo: mailAddressSchema.optional(),
  /** 显式清空已存密码，和「留空不修改」区分开 */
  clearPassword: z.boolean().optional(),
});

export const testMailBodySchema = z.object({
  to: mailAddressSchema.optional(),
  /** 用页面当前表单值试发，不必先保存 */
  config: updateMailSettingsBodySchema.omit({ clearPassword: true }).optional(),
});
