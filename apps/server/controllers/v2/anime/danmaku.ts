import type { Request, Response } from "express";
import { parseQuery } from "../../../common/tools/parse-request.js";
import {
  danmakuCommentQuerySchema,
  danmakuMatchQuerySchema,
  danmakuPoolsQuerySchema,
} from "../../../schemas/v2/anime/danmaku.js";
import {
  getDanmakuComments,
  listDanmakuPools,
  matchDanmakuPool,
} from "../../../services/v2/anime/danmaku.js";
import { DanmakuNotConfiguredError } from "../../../common/api-clients/dandanplay.js";
import success from "../../../common/response/success.js";
import badRequest from "../../../common/response/bad-request.js";
import notFound from "../../../common/response/not-found.js";
import serverError from "../../../common/response/server-error.js";
import { log } from "../../../common/tools/logger.js";

function isNotFound(error: unknown): boolean {
  return error instanceof Error && error.message === "番剧不存在";
}

/** 自动匹配弹幕池，失败不抛错，由 reason 告知前端 */
export async function matchAnimeDanmaku(req: Request, res: Response): Promise<void> {
  const query = parseQuery(danmakuMatchQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await matchDanmakuPool(query.id, query.episode));
  } catch (error) {
    if (isNotFound(error)) return notFound(res);
    log.error(error, `匹配弹幕池失败: laID=${query.id} episode=${query.episode}`);
    return serverError(res);
  }
}

/** 手动选择：候选番剧与剧集列表 */
export async function listAnimeDanmakuPools(req: Request, res: Response): Promise<void> {
  const query = parseQuery(danmakuPoolsQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await listDanmakuPools(query.id, query.keyword));
  } catch (error) {
    if (isNotFound(error)) return notFound(res);
    log.error(error, `查询弹幕池列表失败: laID=${query.id}`);
    return serverError(res, error instanceof Error ? error.message : undefined);
  }
}

/** 拉取指定节目的弹幕（仅限该番剧的候选弹幕池） */
export async function getAnimeDanmakuComments(req: Request, res: Response): Promise<void> {
  const query = parseQuery(danmakuCommentQuerySchema, req, res);
  if (!query) return;

  try {
    const comments = await getDanmakuComments(
      query.id,
      query.animeId,
      query.episodeId,
      query.token,
      query.chConvert as 0 | 1 | 2
    );
    success(res, {
      episodeId: query.episodeId,
      count: comments.length,
      comments,
    });
  } catch (error) {
    if (error instanceof DanmakuNotConfiguredError) {
      return serverError(res, "弹幕功能未配置");
    }
    const message = error instanceof Error ? error.message : String(error);
    if (
      ["节目编号不合法", "弹幕池校验失败", "弹幕池与当前番剧不匹配", "番剧不存在"].includes(
        message
      )
    ) {
      return badRequest(res, message);
    }
    log.error(error, `拉取弹幕失败: episodeId=${query.episodeId}`);
    return serverError(res, message);
  }
}
