import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { isDuplicateEntryError } from "../../../common/database/duplicate-entry.js";
import { inviteCode } from "../../../common/database/schema/invite-code.js";
import { user } from "../../../common/database/schema/user.js";
import { withDeadlockRetry } from "../../../common/database/retry.js";
import { resolveUserDuplicateField } from "./user.js";

/** 注册业务失败（可展示给用户），控制器统一转 400。 */
export class RegisterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegisterError";
  }
}

export interface RegisterUserInput {
  email: string;
  password: string;
  name: string;
  inviteCode: string;
}

/**
 * 原子注册：校验邮箱/昵称、锁定邀请码、建号、写回真实 code_user 全在一个事务中。
 * 任何一步失败整体回滚，不会吞码，也不会一码多用。
 */
export async function registerUser(input: RegisterUserInput): Promise<number> {
  const { email, password, name, inviteCode: code } = input;

  try {
    return await withDeadlockRetry(
      () =>
        db.transaction(async (tx) => {
          const emailRows = await tx
            .select({ id: user.id })
            .from(user)
            .where(eq(user.email, email))
            .limit(1);
          if (emailRows.length > 0) {
            throw new RegisterError("该邮箱已被注册");
          }

          const nameRows = await tx
            .select({ id: user.id })
            .from(user)
            .where(eq(user.name, name))
            .limit(1);
          if (nameRows.length > 0) {
            throw new RegisterError("昵称已存在，请更换一个");
          }

          const now = new Date();
          const inviteRows = await tx
            .select()
            .from(inviteCode)
            .where(eq(inviteCode.code, code))
            .for("update");
          const invite = inviteRows[0];
          const inviteUsable =
            Boolean(invite) &&
            invite.code_user === null &&
            invite.use_time === null &&
            invite.revoked_at === null &&
            (invite.expiration_time === null ||
              invite.expiration_time.getTime() > now.getTime());
          if (!invite || !inviteUsable) {
            throw new RegisterError("邀请码不可用");
          }

          const insertResult = await tx.insert(user).values({
            email,
            password,
            name,
            create_time: now,
          });
          const newUserID = Number(insertResult[0].insertId);
          if (!Number.isInteger(newUserID) || newUserID <= 0) {
            throw new Error("创建用户失败：未获取到用户 ID");
          }

          const updateResult = await tx
            .update(inviteCode)
            .set({ code_user: newUserID, use_time: now })
            .where(
              and(
                eq(inviteCode.code, code),
                isNull(inviteCode.code_user),
                isNull(inviteCode.use_time),
                isNull(inviteCode.revoked_at),
                or(
                  isNull(inviteCode.expiration_time),
                  gt(inviteCode.expiration_time, now),
                ),
              ),
            );
          if (Number(updateResult[0].affectedRows) === 0) {
            throw new RegisterError("邀请码不可用");
          }

          return newUserID;
        }),
      { label: "user-register" },
    );
  } catch (error) {
    // 并发请求可能绕过前置查重，最终在 INSERT 时撞唯一键；
    // 事务已整体回滚，邀请码不会写回 code_user / use_time，这里转成业务 4xx。
    if (error instanceof RegisterError) throw error;
    const field = resolveUserDuplicateField(error);
    if (field === "email") {
      throw new RegisterError("该邮箱已被注册");
    }
    if (field === "name") {
      throw new RegisterError("昵称已存在，请更换一个");
    }
    if (isDuplicateEntryError(error)) {
      throw new RegisterError("注册信息已被占用，请更换邮箱或昵称后重试");
    }
    throw error;
  }
}
