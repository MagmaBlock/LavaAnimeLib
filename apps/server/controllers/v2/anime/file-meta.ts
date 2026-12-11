import type { Request, Response } from "express";
import { parseQuery } from "../../../common/tools/parse-request.js";
import { getFileMetaQuerySchema } from "../../../schemas/v2/anime/file-meta.js";
import { getFileProbeMeta } from "../../../services/v2/anime/file-probe.js";
import success from "../../../common/response/success.js";
import notFound from "../../../common/response/not-found.js";
import serverError from "../../../common/response/server-error.js";
import { log } from "../../../common/tools/logger.js";

export async function getFileMeta(req: Request, res: Response): Promise<void> {
  const query = parseQuery(getFileMetaQuerySchema, req, res);
  if (!query) return;

  try {
    const meta = await getFileProbeMeta(query.drive, query.path);
    success(res, meta);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "存储节点不存在") {
      return notFound(res, message);
    }
    log.error(error, `获取文件元数据失败: drive=${query.drive} path=${query.path}`);
    return serverError(res, message);
  }
}
