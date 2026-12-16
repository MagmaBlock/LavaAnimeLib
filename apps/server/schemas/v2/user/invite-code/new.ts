import { z } from "zod";
import { MAX_ADMIN_INVITE_AMOUNT, MAX_INVITE_EXPIRE_DAYS } from "@lavaanime/shared";

export const createInviteCodeBodySchema = z.object({
  amount: z.number().int().min(1).max(MAX_ADMIN_INVITE_AMOUNT).optional(),
  expirationTime: z.number().int().positive().nullable().optional(),
  expireDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_INVITE_EXPIRE_DAYS)
    .nullable()
    .optional(),
});
