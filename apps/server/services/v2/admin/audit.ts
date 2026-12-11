import { and, count, desc, eq } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { adminAuditLog } from "../../../common/database/schema/admin-audit-log.js";
import { user } from "../../../common/database/schema/user.js";

const MAX_JSON_LENGTH = 12_000;

export interface RecordAdminAuditInput {
  /** 0 表示系统任务；undefined/null 也按系统任务记录 */
  operatorID?: number | null;
  action: string;
  targetType?: string;
  targetID?: number | null;
  before?: unknown;
  after?: unknown;
}

export interface AdminAuditListItem {
  id: number;
  operator_id: number;
  operator_name: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  before_json: string | null;
  after_json: string | null;
  created_at: Date;
}

export interface ListAdminAuditOptions {
  page: number;
  pageSize: number;
  targetType?: string;
  action?: string;
}

function stringifyAuditValue(value: unknown): string | null {
  if (value === undefined) return null;
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return null;
  if (serialized.length <= MAX_JSON_LENGTH) return serialized;
  return JSON.stringify({
    truncated: true,
    length: serialized.length,
    preview: serialized.slice(0, MAX_JSON_LENGTH),
  });
}

/** 追加一条审计记录；不抛业务错误，写入失败由调用方决定是否中断。 */
export async function recordAdminAudit(
  input: RecordAdminAuditInput,
): Promise<void> {
  await db.insert(adminAuditLog).values({
    operator_id: input.operatorID ?? 0,
    action: input.action,
    target_type: input.targetType ?? "anime",
    target_id: input.targetID ?? null,
    before_json: stringifyAuditValue(input.before),
    after_json: stringifyAuditValue(input.after),
  });
}

export async function listAdminAudit(
  options: ListAdminAuditOptions,
): Promise<{ list: AdminAuditListItem[]; total: number }> {
  const { page, pageSize, targetType, action } = options;
  const conditions = [];
  if (targetType) conditions.push(eq(adminAuditLog.target_type, targetType));
  if (action) conditions.push(eq(adminAuditLog.action, action));
  const where = conditions.length ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: adminAuditLog.id,
        operator_id: adminAuditLog.operator_id,
        operator_name: user.name,
        action: adminAuditLog.action,
        target_type: adminAuditLog.target_type,
        target_id: adminAuditLog.target_id,
        before_json: adminAuditLog.before_json,
        after_json: adminAuditLog.after_json,
        created_at: adminAuditLog.created_at,
      })
      .from(adminAuditLog)
      .leftJoin(user, eq(adminAuditLog.operator_id, user.id))
      .where(where)
      .orderBy(desc(adminAuditLog.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(adminAuditLog)
      .where(where),
  ]);

  return {
    list: rows,
    total: Number(totalRows[0]?.total ?? 0),
  };
}
