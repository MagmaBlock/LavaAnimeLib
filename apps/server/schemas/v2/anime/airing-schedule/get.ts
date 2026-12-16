import { z } from "zod";

export const getAiringScheduleQuerySchema = z.object({
  scope: z.enum(["site", "all"]).default("site"),
});
