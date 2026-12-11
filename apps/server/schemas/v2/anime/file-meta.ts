import { z } from "zod";

export const getFileMetaQuerySchema = z.object({
  drive: z.string().min(1).max(100),
  path: z.string().min(1).max(1024),
});
