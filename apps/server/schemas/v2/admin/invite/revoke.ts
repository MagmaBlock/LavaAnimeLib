import { z } from "zod";

export const revokeInviteCodesBodySchema = z.object({
  codes: z.array(z.string().trim().min(1).max(100)).min(1).max(100),
});
