import type { Request, Response } from "express";
import { parseQuery } from "../../../common/tools/parse-request.js";
import {
  danmakuCommentQuerySchema,
  danmakuMatchQuerySchema,
  danmakuPoolEpisodesQuerySchema,
  danmakuPoolsQuerySchema,
} from "../../../schemas/v2/anime/danmaku.js";
import success from "../../../common/response/success.js";
import badRequest from "../../../common/response/bad-request.js";
import notFound from "../../../common/response/not-found.js";
import serverError from "../../../common/response/server-error.js";
import tooManyRequests from "../../../common/response/too-many-requests.js";
import { log } from "../../../common/tools/logger.js";
import {
  DANMAKU_EPISODE_EXPIRED,
  DanmakuDisabledError,
  DanmakuEpisodeGoneError,
  DanmakuNotConfiguredError,
  DanmakuRateLimitError,
  DanmakuUpstreamError,
} from "../../../common/api-clients/dandanplay.js";
import {
  getDanmakuComments,
  listDanmakuPoolCandidates,
  listDanmakuPoolEpisodes,
  matchDanmakuPool,
} from "../../../services/v2/anime/danmaku.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAnimeNotFound(error: unknown): boolean {
  return errorMessage(error) === "番剧不存在";
}

function isTokenClientError(message: string): boolean {
  return (
    message === "弹幕凭证无效" ||
    message === "弹幕凭证已过期" ||
    message === "弹幕凭证与当前番剧不匹配" ||
    message === "弹幕凭证与当前剧集不匹配" ||
    message === "弹幕节目编号不合法"
  );
}

export async function matchAnimeDanmaku(req: Request, res: Response): Promise<void> {
  const query = parseQuery(danmakuMatchQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await matchDanmakuPool(query.id, query.episode));
  } catch (error) {
    if (isAnimeNotFound(error)) {
      notFound(res, "番剧不存在");
      return;
    }
    log.error(error);
    serverError(res, errorMessage(error));
  }
}

export async function listAnimeDanmakuPools(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseQuery(danmakuPoolsQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await listDanmakuPoolCandidates(query.id, query.keyword));
  } catch (error) {
    if (isAnimeNotFound(error)) {
      notFound(res, "番剧不存在");
      return;
    }
    log.error(error);
    serverError(res, errorMessage(error));
  }
}

export async function listAnimeDanmakuPoolEpisodes(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseQuery(danmakuPoolEpisodesQuerySchema, req, res);
  if (!query) return;

  try {
    success(
      res,
      await listDanmakuPoolEpisodes(query.id, query.animeId, query.episode),
    );
  } catch (error) {
    if (isAnimeNotFound(error)) {
      notFound(res, "番剧不存在");
      return;
    }
    if (error instanceof DanmakuNotConfiguredError || error instanceof DanmakuDisabledError) {
      serverError(res, error.message);
      return;
    }
    if (error instanceof DanmakuRateLimitError) {
      tooManyRequests(res, error.message);
      return;
    }
    const message = errorMessage(error);
    if (
      message === "弹幕池编号不合法" ||
      message === "弹幕池不存在或已失效，请重新搜索"
    ) {
      badRequest(res, message);
      return;
    }
    log.error(error);
    serverError(res, message);
  }
}

export async function getAnimeDanmakuComments(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseQuery(danmakuCommentQuerySchema, req, res);
  if (!query) return;

  try {
    success(
      res,
      await getDanmakuComments(query.id, query.animeId, query.episodeId, query.token),
    );
  } catch (error) {
    if (error instanceof DanmakuEpisodeGoneError) {
      badRequest(res, DANMAKU_EPISODE_EXPIRED);
      return;
    }
    if (error instanceof DanmakuRateLimitError) {
      tooManyRequests(res, error.message);
      return;
    }
    if (error instanceof DanmakuNotConfiguredError || error instanceof DanmakuDisabledError) {
      serverError(res, error.message);
      return;
    }
    if (error instanceof DanmakuUpstreamError) {
      log.error(error);
      serverError(res, error.message);
      return;
    }
    if (isAnimeNotFound(error)) {
      notFound(res, "番剧不存在");
      return;
    }
    const message = errorMessage(error);
    if (isTokenClientError(message)) {
      badRequest(res, message);
      return;
    }
    log.error(error);
    serverError(res, message || "获取弹幕失败");
  }
}
