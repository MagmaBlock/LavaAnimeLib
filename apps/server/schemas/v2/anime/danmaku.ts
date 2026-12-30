import { z } from "zod";

export const danmakuMatchQuerySchema = z.object({
  id: z.coerce.number().int().positive("番剧 ID 不合法"),
  episode: z.string().trim().min(1, "缺少集数").max(32, "集数过长"),
});

export const danmakuPoolsQuerySchema = z.object({
  id: z.coerce.number().int().positive("番剧 ID 不合法"),
  keyword: z.string().trim().min(1, "搜索关键词不能为空").max(128, "搜索关键词过长").optional(),
});

export const danmakuPoolEpisodesQuerySchema = z.object({
  id: z.coerce.number().int().positive("番剧 ID 不合法"),
  animeId: z.string().trim().regex(/^\d+$/, "弹幕池编号不合法"),
  episode: z.string().trim().min(1).max(32).optional(),
});

export const danmakuCommentQuerySchema = z.object({
  id: z.coerce.number().int().positive("番剧 ID 不合法"),
  animeId: z.string().trim().regex(/^\d+$/, "弹幕池编号不合法"),
  episodeId: z.string().trim().regex(/^\d+$/, "弹幕节目编号不合法"),
  token: z
    .string()
    .trim()
    .min(16, "弹幕凭证不合法")
    .max(4096, "弹幕凭证过长")
    .regex(/^[A-Za-z0-9_.-]+$/, "弹幕凭证不合法"),
});
