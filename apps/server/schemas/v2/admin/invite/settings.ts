import { z } from "zod";
import {
  MAX_INVITE_EXPIRE_DAYS,
  MAX_INVITE_MIN_REGISTER_DAYS,
  MAX_INVITE_MONTHLY_QUOTA,
} from "@lavaanime/shared";

export const updateInvitePolicyBodySchema = z.object({
  enabled: z.boolean().optional(),
  requireVerifiedEmail: z.boolean().optional(),
  minRegisterDays: z
    .number()
    .int()
    .min(0)
    .max(MAX_INVITE_MIN_REGISTER_DAYS)
    .optional(),
  monthlyQuota: z
    .number()
    .int()
    .min(0)
    .max(MAX_INVITE_MONTHLY_QUOTA)
    .optional(),
  defaultExpireDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_INVITE_EXPIRE_DAYS)
    .nullable()
    .optional(),
  allowNeverExpire: z.boolean().optional(),
  maxExpireDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_INVITE_EXPIRE_DAYS)
    .nullable()
    .optional(),
});
