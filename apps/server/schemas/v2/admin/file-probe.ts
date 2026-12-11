import { z } from "zod";

export const fileProbeListQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
  status: z
    .enum(["all", "ok", "partial", "unsupported", "failed", "unprobed"])
    .optional()
    .default("all"),
  search: z.string().trim().max(200).optional(),
  driveId: z.string().trim().min(1).max(100).optional(),
});

const singleRefreshSchema = z.object({
  driveId: z.string().trim().min(1).max(100),
  path: z.string().trim().min(1).max(1024),
});

const batchRefreshSchema = z.object({
  scope: z.enum(["unprobed", "failed"]),
  limit: z.number().int().min(1).max(50).optional().default(20),
});

export const fileProbeRefreshBodySchema = z.union([
  singleRefreshSchema,
  batchRefreshSchema,
]);

export const fileProbeSettingsBodySchema = z.object({
  autoProbeOnSync: z.boolean().optional(),
  dripEnabled: z.boolean().optional(),
  dripIntervalMinutes: z.number().int().min(10).max(1440).optional(),
  dripBatchSize: z.number().int().min(1).max(100).optional(),
});
