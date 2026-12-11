import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockLimit, mockGetMeta, mockLog } = vi.hoisted(() => {
  const mockLimit = vi.fn();
  const chain: Record<string, unknown> = {};
  chain.from = vi.fn(() => chain);
  chain.leftJoin = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = mockLimit;
  return {
    mockSelect: vi.fn(() => chain),
    mockLimit,
    mockGetMeta: vi.fn(),
    mockLog: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock("../../common/database/connection.js", () => ({
  db: { select: mockSelect, execute: vi.fn() },
}));
vi.mock("../../common/tools/logger.js", () => ({ log: mockLog }));
vi.mock("../../services/v2/anime/file-probe.js", () => ({
  getFileProbeMeta: mockGetMeta,
}));
vi.mock("../../services/v2/anime/file-probe-jobs.js", async () => {
  const { sql } = await import("drizzle-orm");
  return {
    videoFileCondition: () => sql`1 = 1`,
    getFileProbeDripRunState: () => ({
      running: false,
      lastRunAt: null,
      lastRunProcessed: 0,
      lastRunSuccess: 0,
      lastRunFailed: 0,
    }),
  };
});
vi.mock("../../services/v2/anime/file-probe-settings.js", () => ({
  getFileProbeSettings: async () => ({
    autoProbeOnSync: true,
    dripEnabled: true,
    dripIntervalMinutes: 60,
    dripBatchSize: 20,
  }),
}));

import {
  refreshFileProbe,
  refreshFileProbeBatch,
} from "../../services/v2/admin/file-probe.js";

beforeEach(() => {
  vi.clearAllMocks();
  mockGetMeta.mockResolvedValue({ status: "ok" });
});

describe("refreshFileProbe", () => {
  it("有效视频应以 force 模式探测，绕过缓存", async () => {
    mockLimit.mockResolvedValue([{ name: "ep01.mkv" }]);

    await refreshFileProbe("D1", "/anime/ep01.mkv");

    expect(mockGetMeta).toHaveBeenCalledWith("D1", "/anime/ep01.mkv", { force: true });
  });

  it("索引中不存在或非视频时拒绝探测", async () => {
    mockLimit.mockResolvedValueOnce([]);
    await expect(refreshFileProbe("D1", "/nope.mkv")).rejects.toThrow(
      "文件不在有效视频索引中",
    );

    mockLimit.mockResolvedValueOnce([{ name: "readme.txt" }]);
    await expect(refreshFileProbe("D1", "/readme.txt")).rejects.toThrow(
      "文件不在有效视频索引中",
    );
    expect(mockGetMeta).not.toHaveBeenCalled();
  });
});

describe("refreshFileProbeBatch", () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    driveId: "D1",
    path: `/anime/ep${index + 1}.mkv`,
    name: `ep${index + 1}.mkv`,
  }));

  it("批量上限硬限制为 30，且每个文件强制刷新", async () => {
    mockLimit.mockResolvedValue(rows);

    const result = await refreshFileProbeBatch("unprobed", 999);

    expect(mockLimit).toHaveBeenCalledWith(30);
    expect(mockGetMeta).toHaveBeenCalledTimes(30);
    expect(mockGetMeta).toHaveBeenCalledWith("D1", "/anime/ep1.mkv", { force: true });
    expect(result).toEqual({
      requested: 30,
      processed: 30,
      succeeded: 30,
      failed: 0,
    });
  });

  it("单个文件探测异常只计入失败，不中断整批", async () => {
    mockLimit.mockResolvedValue(rows.slice(0, 2));
    mockGetMeta
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ status: "failed" });

    const result = await refreshFileProbeBatch("failed", 20);

    expect(result).toEqual({
      requested: 2,
      processed: 2,
      succeeded: 0,
      failed: 2,
    });
    expect(mockLog.warn).toHaveBeenCalled();
  });
});
