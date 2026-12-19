import { describe, it, expect, beforeAll } from "vitest";
import { getFormattedPassword } from "../../services/v2/user/password.js";
import {
  findUser,
  findUserByID,
  checkEmailExists,
  checkNameExists,
  updateUserEmail,
  updateUserName,
  resolveUserDuplicateField,
} from "../../services/v2/user/user.js";
import { insertTestUser } from "../helpers/user.js";

const TS = Date.now();
const testEmail = `test_${TS}@example.com`;
const testName = `tester_${TS}`;
const otherEmail = `other_${TS}@example.com`;
const otherName = `other_${TS}`;

let otherUserID: number;

beforeAll(async () => {
  const hash = getFormattedPassword("test_pass");
  await insertTestUser(testEmail, hash, testName);
  otherUserID = await insertTestUser(otherEmail, hash, otherName);
});

describe("findUser", () => {
  it("应通过用户名找到用户", async () => {
    const user = await findUser(testName);
    expect(user).not.toBe(false);
    expect(user.name).toBe(testName);
    expect(user.data).toBeDefined();
    expect(user.password).toBeDefined();
  });

  it("应通过邮箱找到用户", async () => {
    const user = await findUser(testEmail);
    expect(user).not.toBe(false);
    expect(user.email).toBe(testEmail);
  });

  it("不存在的账号应返回 false", async () => {
    expect(await findUser("nonexistent_user_12345")).toBe(false);
  });
});

describe("findUserByID", () => {
  it("已创建的用户应可通过 ID 找到", async () => {
    const user = await findUser(testName);
    const byID = await findUserByID(user.id);
    expect(byID).not.toBe(false);
    expect(byID.name).toBe(testName);
  });

  it("不存在的 ID 应返回 false", async () => {
    expect(await findUserByID(99999)).toBe(false);
  });

  it("空值应返回 false", async () => {
    expect(await findUserByID(null)).toBe(false);
    expect(await findUserByID(undefined)).toBe(false);
  });
});

describe("checkEmailExists", () => {
  it("已注册的邮箱应返回 true", async () => {
    expect(await checkEmailExists(testEmail)).toBe(true);
  });

  it("未注册的邮箱应返回 false", async () => {
    expect(await checkEmailExists("nonexistent@test.com")).toBe(false);
  });
});

describe("checkNameExists", () => {
  it("已注册的用户名应返回 true", async () => {
    expect(await checkNameExists(testName)).toBe(true);
  });

  it("未注册的用户名应返回 false", async () => {
    expect(await checkNameExists("nonexistent_user_xyz")).toBe(false);
  });
});

describe("resolveUserDuplicateField", () => {
  it("识别 Drizzle cause 链中的邮箱唯一键冲突", () => {
    const error = new Error("Failed query: insert into user", {
      cause: {
        errno: 1062,
        code: "ER_DUP_ENTRY",
        message: "Duplicate entry 'x' for key 'user.uq_user_email'",
      },
    });
    expect(resolveUserDuplicateField(error)).toBe("email");
  });

  it("识别昵称唯一键冲突", () => {
    const error = {
      errno: 1062,
      code: "ER_DUP_ENTRY",
      message: "Duplicate entry 'x' for key 'uq_user_name'",
    };
    expect(resolveUserDuplicateField(error)).toBe("name");
  });

  it("其他错误返回 null", () => {
    expect(resolveUserDuplicateField(new Error("boom"))).toBeNull();
  });
});

describe("updateUserName / updateUserEmail 唯一约束冲突", () => {
  it("改名撞昵称唯一键应抛出业务冲突错误", async () => {
    await expect(updateUserName(otherUserID, testName)).rejects.toMatchObject({
      name: "UserConflictError",
      field: "name",
      message: "昵称已存在，请更换一个",
    });
  });

  it("换绑撞邮箱唯一键应抛出业务冲突错误", async () => {
    await expect(updateUserEmail(otherUserID, testEmail)).rejects.toMatchObject({
      name: "UserConflictError",
      field: "email",
      message: "该邮箱已被注册",
    });
  });
});
