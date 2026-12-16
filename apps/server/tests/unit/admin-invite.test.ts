import { describe, it, expect } from "vitest";
import {
  getAllValidCodes,
  deleteInviteCode,
} from "../../services/v2/admin/invite.js";
import { generateInviteCode, saveInviteCode } from "../../services/v2/user/invite-code.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { eq } from "drizzle-orm";

describe("getAllValidCodes", () => {
  it("应返回有效邀请码列表", async () => {
    const result = await getAllValidCodes();
    expect(Array.isArray(result)).toBe(true);
    for (const code of result) {
      expect(code.code).toBeDefined();
      expect(typeof code.code).toBe("string");
    }
  });
});

describe("getAllValidCodes 过滤规则", () => {
  it("应排除已撤销、已使用与已过期的邀请码", async () => {
    const validCode = generateInviteCode();
    const revokedCode = generateInviteCode();
    const expiredCode = generateInviteCode();
    const usedCode = generateInviteCode();
    await saveInviteCode(validCode, 1, null);
    await saveInviteCode(revokedCode, 1, null);
    await saveInviteCode(expiredCode, 1, new Date(Date.now() - 60_000));
    await saveInviteCode(usedCode, 1, null);
    await db
      .update(inviteCode)
      .set({ revoked_at: new Date(), revoked_by: 1 })
      .where(eq(inviteCode.code, revokedCode));
    await db
      .update(inviteCode)
      .set({ code_user: 123, use_time: new Date() })
      .where(eq(inviteCode.code, usedCode));

    const codes = (await getAllValidCodes()).map((item) => item.code);
    expect(codes).toContain(validCode);
    expect(codes).not.toContain(revokedCode);
    expect(codes).not.toContain(expiredCode);
    expect(codes).not.toContain(usedCode);
  });
});

describe("deleteInviteCode", () => {
  it("删除已存在的邀请码", async () => {
    const code = generateInviteCode();
    await saveInviteCode(code, 1, null);
    const result = await deleteInviteCode(code);
    expect(result).toBeDefined();
  });

  it("非字符串参数应抛错", async () => {
    await expect(deleteInviteCode(123 as any)).rejects.toBeDefined();
    await expect(deleteInviteCode(null as any)).rejects.toBeDefined();
    await expect(deleteInviteCode(undefined as any)).rejects.toBeDefined();
  });
});
