import { describe, it, expect } from "vitest";
import {
  getDuplicateEntryKey,
  isDuplicateEntryError,
} from "../../common/database/duplicate-entry.js";

describe("isDuplicateEntryError", () => {
  it("识别 mysql2 直接抛出的 ER_DUP_ENTRY（errno 1062）", () => {
    expect(isDuplicateEntryError({ errno: 1062, code: "ER_DUP_ENTRY" })).toBe(true);
  });

  it("识别 ER_DUP_KEY", () => {
    expect(isDuplicateEntryError({ code: "ER_DUP_KEY" })).toBe(true);
  });

  it("识别 Drizzle 包装在 cause 链里的错误", () => {
    const error = new Error("DrizzleQueryError", {
      cause: { errno: 1062, code: "ER_DUP_ENTRY", message: "Duplicate entry" },
    });
    expect(isDuplicateEntryError(error)).toBe(true);
  });

  it("普通错误与 deadlock 不算唯一键冲突", () => {
    expect(isDuplicateEntryError(new Error("boom"))).toBe(false);
    expect(isDuplicateEntryError({ errno: 1213, code: "ER_LOCK_DEADLOCK" })).toBe(false);
  });

  it("循环 cause 不会死循环", () => {
    const error: Record<string, unknown> = { message: "loop" };
    error.cause = error;
    expect(isDuplicateEntryError(error)).toBe(false);
  });
});

describe("getDuplicateEntryKey", () => {
  it("解析 MariaDB 格式索引名", () => {
    const error = {
      errno: 1062,
      code: "ER_DUP_ENTRY",
      message: "Duplicate entry 'a@b.com' for key 'uq_user_email'",
    };
    expect(getDuplicateEntryKey(error)).toBe("uq_user_email");
  });

  it("解析 MySQL 带表名前缀的索引名", () => {
    const error = new Error("wrapper", {
      cause: {
        errno: 1062,
        code: "ER_DUP_ENTRY",
        message: "Duplicate entry 'tester' for key 'user.uq_user_name'",
      },
    });
    expect(getDuplicateEntryKey(error)).toBe("uq_user_name");
  });

  it("从 sqlMessage 字段解析", () => {
    const error = {
      errno: 1062,
      code: "ER_DUP_ENTRY",
      sqlMessage: "Duplicate entry 'x' for key 'uq_user_name'",
    };
    expect(getDuplicateEntryKey(error)).toBe("uq_user_name");
  });

  it("非唯一键冲突或无法解析时返回 null", () => {
    expect(getDuplicateEntryKey(new Error("boom"))).toBeNull();
    expect(
      getDuplicateEntryKey({ errno: 1062, code: "ER_DUP_ENTRY", message: "no key here" }),
    ).toBeNull();
  });
});
