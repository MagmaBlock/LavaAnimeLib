import { z } from "zod";
import { VOTE_MAX_SELECTABLE_LIMIT } from "@lavaanime/shared";

const httpUrlSchema = z
  .string()
  .trim()
  .min(1, "请填写链接地址")
  .max(500, "链接地址过长")
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        Boolean(url.hostname)
      );
    } catch {
      return false;
    }
  }, "链接必须是有效的 http(s) 地址");

const dateValueSchema = z
  .union([z.string().trim().min(1, "请填写时间"), z.date(), z.number()])
  .transform((value) => (value instanceof Date ? value : new Date(value)))
  .refine((value) => !Number.isNaN(value.getTime()), "时间格式不正确");

export const adminVoteDetailQuerySchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^\d+$/, "id 必须是正整数")
    .transform((value) => Number(value))
    .pipe(z.number().int().positive()),
});

export const saveVotePollBodySchema = z.object({
  id: z.number().int().positive().optional(),
  title: z.string().trim().min(1, "请填写投票标题").max(200, "标题不能超过 200 字"),
  seasonYear: z.number().int().min(2000, "年份不合理").max(2100, "年份不合理"),
  seasonMonth: z.number().int().min(1, "月份不合理").max(12, "月份不合理"),
  description: z.string().max(5000, "说明文案不能超过 5000 字").optional(),
  guideLinks: z
    .array(
      z.object({
        title: z.string().trim().min(1, "请填写导视链接标题").max(100),
        url: httpUrlSchema,
      })
    )
    .max(20, "导视链接最多 20 个")
    .optional(),
  maxVotes: z
    .number()
    .int()
    .min(1, "最多可选数至少为 1")
    .max(VOTE_MAX_SELECTABLE_LIMIT, `最多可选数不能超过 ${VOTE_MAX_SELECTABLE_LIMIT}`)
    .optional(),
  plannedCount: z.number().int().min(1).max(500).nullable().optional(),
  startTime: dateValueSchema,
  endTime: dateValueSchema,
  status: z.enum(["draft", "open", "closed"]).optional(),
  showOnHome: z.boolean().optional(),
  showOnIndex: z.boolean().optional(),
  showLiveVotes: z.boolean().optional(),
  cloneFromPollId: z.number().int().positive().optional(),
});

export const deleteVotePollBodySchema = z.object({
  id: z.number().int().positive(),
});

export const importBangumiBodySchema = z.object({
  pollId: z.number().int().positive(),
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
});

export const addVoteOptionBodySchema = z.object({
  pollId: z.number().int().positive(),
  bgmid: z.number().int().positive().max(99999999),
});

export const setOptionVisibilityBodySchema = z.object({
  pollId: z.number().int().positive(),
  optionIds: z.array(z.number().int().positive()).min(1).max(500),
  hidden: z.boolean(),
});

export const removeVoteOptionBodySchema = z.object({
  pollId: z.number().int().positive(),
  optionId: z.number().int().positive(),
  force: z.boolean().optional(),
});
