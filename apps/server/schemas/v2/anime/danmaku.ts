import { z } from "zod";

export const danmakuMatchQuerySchema = z.object({
  id: z.coerce.number().int().positive(),
  episode: z.string().trim().min(1).max(32),
});

export const danmakuPoolsQuerySchema = z.object({
  id: z.coerce.number().int().positive(),
  keyword: z.string().trim().min(1).max(128).optional(),
});

export const danmakuCommentQuerySchema = z.object({
  id: z.coerce.number().int().positive(),
  animeId: z.coerce.string().regex(/^\d+$/, "弹幕池编号不合法"),
  episodeId: z.coerce.string().regex(/^\d+$/, "节目编号不合法"),
  token: z.coerce.string().regex(/^[A-Za-z0-9_-]{16,256}$/, "弹幕池凭证不合法"),
  chConvert: z.coerce.number().int().min(0).max(2).default(0),
});
