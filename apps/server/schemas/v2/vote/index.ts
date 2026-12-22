import { z } from "zod";
import { VOTE_MAX_REMARK_LENGTH } from "@lavaanime/shared";

export const voteDetailQuerySchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^\d+$/, "id 必须是正整数")
    .transform((value) => Number(value))
    .pipe(z.number().int().positive())
    .optional(),
  preview: z.enum(["1", "true"]).optional(),
});

export const voteSubmitBodySchema = z.object({
  pollId: z.number().int().positive(),
  optionIds: z.array(z.number().int().positive()).max(200),
  remark: z
    .string()
    .max(VOTE_MAX_REMARK_LENGTH, `备注不能超过 ${VOTE_MAX_REMARK_LENGTH} 字`)
    .optional(),
});
