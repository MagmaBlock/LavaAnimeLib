import cache from "../../../common/cache.js";
import { db } from "../../../common/database/connection.js";
import { user } from "../../../common/database/schema/user.js";
import { parseJsonField } from "../../../common/tools/parse-json-field.js";
import { eq } from "drizzle-orm";
import { withDeadlockRetry } from "../../../common/database/retry.js";

export async function updateUserData(data: Record<string, unknown>, userID: number): Promise<void> {
  if (!data || !userID) throw new Error("未提供 userID");

  const dataStr = JSON.stringify(data);

  await db.update(user).set({ data: dataStr }).where(eq(user.id, userID));
  delete cache.user[userID];
}

export async function changeUserPassword(userID: number, password: string): Promise<void> {
  if (!userID || !password) throw new Error("未提供 userID 或 password");

  await db.update(user).set({ password }).where(eq(user.id, userID));
  delete cache.user[userID];
}

export async function updateUserSettings(settingsData: Record<string, unknown>, userID: number): Promise<void> {
  if (!settingsData || !userID) throw new Error("未提供 userID");

  const settingsStr = JSON.stringify(settingsData);

  await db.update(user).set({ settings: settingsStr }).where(eq(user.id, userID));
  delete cache.user[userID];
}

export interface UserPermissionPatch {
  admin?: boolean;
  invite?: boolean;
  /** null 表示清除单人覆盖额度，恢复沿用全局 monthlyQuota */
  inviteQuota?: number | null;
}

/**
 * 仅安全合并更新 user.data.permission，保留 avatar 等其他字段，并清理用户缓存。
 */
export async function updateUserPermission(
  userID: number,
  patch: UserPermissionPatch,
): Promise<void> {
  if (!userID) throw new Error("未提供 userID");

  await withDeadlockRetry(
    () =>
      db.transaction(async (tx) => {
        const rows = await tx
          .select({ data: user.data })
          .from(user)
          .where(eq(user.id, userID))
          .for("update");
        if (rows.length === 0) return;

        const existingData = parseJsonField(rows[0].data) ?? {};
        const existingPermissionRaw = existingData.permission;
        const existingPermission =
          existingPermissionRaw &&
          typeof existingPermissionRaw === "object" &&
          !Array.isArray(existingPermissionRaw)
            ? { ...(existingPermissionRaw as Record<string, unknown>) }
            : {};

        if (typeof patch.admin === "boolean") {
          existingPermission.admin = patch.admin;
        }
        if (typeof patch.invite === "boolean") {
          existingPermission.invite = patch.invite;
        }
        if (patch.inviteQuota === null) {
          delete existingPermission.inviteQuota;
        } else if (typeof patch.inviteQuota === "number") {
          existingPermission.inviteQuota = patch.inviteQuota;
        }

        const nextData = { ...existingData, permission: existingPermission };
        await tx
          .update(user)
          .set({ data: JSON.stringify(nextData) })
          .where(eq(user.id, userID));
      }),
    { label: "user-permission-update" },
  );

  delete cache.user[userID];
}
