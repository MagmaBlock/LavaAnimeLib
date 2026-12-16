import { z } from "zod";

export const previewInviteCodeQuerySchema = z.object({
  code: z.string().trim().min(1).max(100),
});
