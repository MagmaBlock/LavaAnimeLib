import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  like,
  lte,
  or,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { db } from "../../../common/database/connection.js";
import { inviteCode } from "../../../common/database/schema/invite-code.js";
import { user } from "../../../common/database/schema/user.js";
import { withDeadlockRetry } from "../../../common/database/retry.js";
import { log } from "../../../common/tools/logger.js";
import { deriveInviteCodeStatus } from "@lavaanime/shared";
import type {
  AdminInviteCodeItem,
  AdminInviteCodeListData,
  AdminInviteRevokeResult,
  InviteCodeStatus,
} from "@lavaanime/shared";
import { recordAdminAudit } from "./audit.js";

interface ValidCodeResult {
  code: string;
  expirationTime: number | null;
}

export async function getAllValidCodes(): Promise<ValidCodeResult[]> {
  const now = new Date();
  const rows = await db
    .select()
    .from(inviteCode)
    .where(
      and(
        isNull(inviteCode.code_user),
        isNull(inviteCode.use_time),
        isNull(inviteCode.revoked_at),
        or(
          gt(inviteCode.expiration_time, now),
          isNull(inviteCode.expiration_time),
        ),
      ),
    )
    .orderBy(inviteCode.create_time);

  return rows.map((code) => ({
    code: code.code,
    expirationTime:
      code.expiration_time instanceof Date
        ? code.expiration_time.getTime()
        : null,
  }));
}

export async function deleteInviteCode(code: string): Promise<unknown> {
  if (typeof code !== "string") throw new Error("邀请码不是 String!");
  return await db.delete(inviteCode).where(eq(inviteCode.code, code));
}

function toIso(value: Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function escapeLike(keyword: string): string {
  return keyword.replace(/[\\%_]/g, "\\$&");
}

export interface ListAdminInviteCodesOptions {
  page: number;
  pageSize: number;
  status: InviteCodeStatus | "all";
  source: "admin" | "user" | "all";
  keyword?: string;
}

const creatorUser = alias(user, "invite_creator_user");
const usedByUser = alias(user, "invite_used_by_user");
const revokedByUser = alias(user, "invite_revoked_by_user");

export async function listAdminInviteCodes(
  options: ListAdminInviteCodesOptions,
): Promise<AdminInviteCodeListData> {
  const { page, pageSize, status, source, keyword } = options;
  const now = new Date();
  const conditions: SQL[] = [];

  if (source !== "all") {
    conditions.push(eq(inviteCode.source, source));
  }

  if (status === "revoked") {
    conditions.push(isNotNull(inviteCode.revoked_at));
  } else if (status === "used") {
    conditions.push(
      and(
        isNull(inviteCode.revoked_at),
        or(isNotNull(inviteCode.code_user), isNotNull(inviteCode.use_time)),
      )!,
    );
  } else if (status === "expired") {
    conditions.push(
      and(
        isNull(inviteCode.revoked_at),
        isNull(inviteCode.code_user),
        isNull(inviteCode.use_time),
        isNotNull(inviteCode.expiration_time),
        lte(inviteCode.expiration_time, now),
      )!,
    );
  } else if (status === "valid") {
    conditions.push(
      and(
        isNull(inviteCode.revoked_at),
        isNull(inviteCode.code_user),
        isNull(inviteCode.use_time),
        or(
          isNull(inviteCode.expiration_time),
          gt(inviteCode.expiration_time, now),
        ),
      )!,
    );
  }

  const trimmedKeyword = keyword?.trim();
  if (trimmedKeyword) {
    const pattern = `%${escapeLike(trimmedKeyword)}%`;
    conditions.push(
      or(
        like(inviteCode.code, pattern),
        like(creatorUser.name, pattern),
        like(creatorUser.email, pattern),
        like(usedByUser.name, pattern),
        like(usedByUser.email, pattern),
      )!,
    );
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        code: inviteCode.code,
        source: inviteCode.source,
        create_time: inviteCode.create_time,
        use_time: inviteCode.use_time,
        expiration_time: inviteCode.expiration_time,
        revoked_at: inviteCode.revoked_at,
        code_user: inviteCode.code_user,
        creator_id: creatorUser.id,
        creator_name: creatorUser.name,
        creator_email: creatorUser.email,
        used_id: usedByUser.id,
        used_name: usedByUser.name,
        used_email: usedByUser.email,
        revoked_by_id: revokedByUser.id,
        revoked_by_name: revokedByUser.name,
        revoked_by_email: revokedByUser.email,
      })
      .from(inviteCode)
      .leftJoin(creatorUser, eq(inviteCode.code_creator, creatorUser.id))
      .leftJoin(usedByUser, eq(inviteCode.code_user, usedByUser.id))
      .leftJoin(revokedByUser, eq(inviteCode.revoked_by, revokedByUser.id))
      .where(where)
      .orderBy(desc(inviteCode.create_time), desc(inviteCode.code))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(inviteCode)
      .leftJoin(creatorUser, eq(inviteCode.code_creator, creatorUser.id))
      .leftJoin(usedByUser, eq(inviteCode.code_user, usedByUser.id))
      .where(where),
  ]);

  const list: AdminInviteCodeItem[] = rows.map((row) => ({
    code: row.code,
    source: row.source === "user" ? "user" : "admin",
    status: deriveInviteCodeStatus(row, now),
    createTime: toIso(row.create_time),
    useTime: toIso(row.use_time),
    expirationTime: toIso(row.expiration_time),
    revokedAt: toIso(row.revoked_at),
    creator:
      row.creator_id !== null && row.creator_name !== null && row.creator_email !== null
        ? {
            id: row.creator_id,
            name: row.creator_name,
            email: row.creator_email,
          }
        : null,
    usedBy:
      row.used_id !== null && row.used_name !== null && row.used_email !== null
        ? {
            id: row.used_id,
            name: row.used_name,
            email: row.used_email,
          }
        : null,
    revokedBy:
      row.revoked_by_id !== null &&
      row.revoked_by_name !== null &&
      row.revoked_by_email !== null
        ? {
            id: row.revoked_by_id,
            name: row.revoked_by_name,
            email: row.revoked_by_email,
          }
        : null,
  }));

  return { list, total: Number(totalRows[0]?.total ?? 0) };
}

export async function revokeInviteCodesByAdmin(
  adminID: number,
  codes: string[],
): Promise<AdminInviteRevokeResult> {
  const uniqueCodes = [...new Set(codes.map((code) => code.trim()).filter(Boolean))];
  if (uniqueCodes.length === 0) return { revoked: 0, skipped: 0 };

  const result = await withDeadlockRetry(
    () =>
      db.transaction(async (tx) => {
        const now = new Date();
        const [updateResult] = await tx
          .update(inviteCode)
          .set({ revoked_at: now, revoked_by: adminID })
          .where(
            and(
              inArray(inviteCode.code, uniqueCodes),
              isNull(inviteCode.revoked_at),
              isNull(inviteCode.code_user),
              isNull(inviteCode.use_time),
            ),
          );
        const revoked = Number(updateResult.affectedRows ?? 0);
        return { revoked, skipped: uniqueCodes.length - revoked };
      }),
    { label: "invite-admin-revoke" },
  );

  try {
    await recordAdminAudit({
      operatorID: adminID,
      action: "invite_revoke",
      targetType: "invite",
      before: { codes: uniqueCodes },
      after: result,
    });
  } catch (error) {
    log.warn(error, "记录邀请码撤销审计失败");
  }

  return result;
}
