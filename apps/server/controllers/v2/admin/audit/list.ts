import type { Request, Response } from "express";
import { parseQuery } from "../../../../common/tools/parse-request.js";
import { adminAuditListQuerySchema } from "../../../../schemas/v2/admin/anime.js";
import success from "../../../../common/response/success.js";
import serverError from "../../../../common/response/server-error.js";
import { log } from "../../../../common/tools/logger.js";
import { listAdminAudit } from "../../../../services/v2/admin/audit.js";

export async function listAdminAuditController(req: Request, res: Response): Promise<void> {
  const query = parseQuery(adminAuditListQuerySchema, req, res);
  if (!query) return;

  try {
    success(res, await listAdminAudit(query));
  } catch (error) {
    log.error(error);
    serverError(res);
  }
}
