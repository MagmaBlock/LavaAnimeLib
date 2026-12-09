import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSelect = vi.fn();
const mockFrom = vi.fn();
const mockExecute = vi.fn();

const mockBootstrapAdmin = vi.hoisted(() => ({
  email: "admin@lavaanime.local",
  name: "admin",
  password: undefined as string | undefined,
}));

vi.mock("../../common/database/connection.js", () => ({
  db: {
    select: (...args: unknown[]) => mockSelect(...args),
    execute: (...args: unknown[]) => mockExecute(...args),
  },
}));

vi.mock("../../common/env.js", () => ({
  default: { bootstrapAdmin: mockBootstrapAdmin },
}));

vi.mock("../../common/tools/logger.js", () => ({
  log: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../services/v2/user/password.js", () => ({
  getFormattedPassword: vi.fn((pw: string) => `hashed_${pw}`),
}));

import { log } from "../../common/tools/logger.js";
import { getFormattedPassword } from "../../services/v2/user/password.js";
import { bootstrapFirstAdmin } from "../../tasks/v2/bootstrap.js";

beforeEach(() => {
  vi.clearAllMocks();
  mockBootstrapAdmin.email = "admin@lavaanime.local";
  mockBootstrapAdmin.name = "admin";
  mockBootstrapAdmin.password = undefined;
  mockSelect.mockReturnValue({ from: mockFrom });
});

describe("bootstrapFirstAdmin", () => {
  it("用户表为空时应创建管理员并返回 bootstrapped: true", async () => {
    mockFrom.mockResolvedValue([{ c: 0 }]);
    mockExecute.mockResolvedValue(undefined);

    const result = await bootstrapFirstAdmin();

    expect(result).toEqual({
      bootstrapped: true,
      email: "admin@lavaanime.local",
      name: "admin",
    });
    expect(mockExecute).toHaveBeenCalledOnce();
  });

  it("未配置密码时应生成随机强口令并只在创建日志中打印一次", async () => {
    mockFrom.mockResolvedValue([{ c: 0 }]);
    mockExecute.mockResolvedValue(undefined);

    await bootstrapFirstAdmin();

    expect(getFormattedPassword).toHaveBeenCalledOnce();
    const generated = vi.mocked(getFormattedPassword).mock.calls[0][0];
    expect(generated).toMatch(/^Lava-.{20,}$/);

    expect(log.warn).toHaveBeenCalledOnce();
    const message = vi.mocked(log.warn).mock.calls[0][1] as string;
    expect(message).toContain(generated);
    expect(message).toContain("随机初始密码");
  });

  it("配置密码时应使用环境变量中的账号和密码，且不在日志中打印密码", async () => {
    mockBootstrapAdmin.email = "root@example.com";
    mockBootstrapAdmin.name = "boss";
    mockBootstrapAdmin.password = "S3cret!Pass";
    mockFrom.mockResolvedValue([{ c: 0 }]);
    mockExecute.mockResolvedValue(undefined);

    const result = await bootstrapFirstAdmin();

    expect(result).toEqual({
      bootstrapped: true,
      email: "root@example.com",
      name: "boss",
    });
    expect(getFormattedPassword).toHaveBeenCalledWith("S3cret!Pass");
    expect(log.warn).toHaveBeenCalledOnce();
    const message = vi.mocked(log.warn).mock.calls[0][1] as string;
    expect(message).not.toContain("S3cret!Pass");
    expect(message).toContain("BOOTSTRAP_ADMIN_PASSWORD");
  });

  it("用户表不为空时应跳过创建并返回 bootstrapped: false", async () => {
    mockFrom.mockResolvedValue([{ c: 5 }]);

    const result = await bootstrapFirstAdmin();

    expect(result).toEqual({
      bootstrapped: false,
      email: "",
      name: "",
    });
    expect(mockExecute).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("用户表返回 null/undefined count 时应视为 0 并创建管理员", async () => {
    mockFrom.mockResolvedValue([{}]);
    mockExecute.mockResolvedValue(undefined);

    const result = await bootstrapFirstAdmin();

    expect(result).toEqual({
      bootstrapped: true,
      email: "admin@lavaanime.local",
      name: "admin",
    });
    expect(mockExecute).toHaveBeenCalledOnce();
  });
});
