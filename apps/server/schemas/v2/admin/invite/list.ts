import { z } from "zod";

export const adminInviteListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["all", "valid", "used", "expired", "revoked"]).default("all"),
  source: z.enum(["all", "admin", "user"]).default("all"),
  keyword: z.string().trim().max(100).optional(),
});
