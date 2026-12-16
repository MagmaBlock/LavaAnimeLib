import { z } from "zod";
import { MAX_INVITE_QUOTA_OVERRIDE } from "@lavaanime/shared";

export const updatePermissionBodySchema = z.object({
  permission: z.object({
    admin: z.boolean().optional(),
    invite: z.boolean().optional(),
    inviteQuota: z
      .number()
      .int()
      .min(0)
      .max(MAX_INVITE_QUOTA_OVERRIDE)
      .nullable()
      .optional(),
  }),
  userID: z.number().int().min(1),
});
