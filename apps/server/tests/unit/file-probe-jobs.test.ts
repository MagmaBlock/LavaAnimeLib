import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileProbeMeta } from "@lavaanime/shared";

const { mockSelect, mockOrderBy, mockGetSettings, mockGetMeta, mockLog } = vi.hoisted(() => {
  const mockOrderBy = vi.fn();
  const chain: Record<string, unknown> = {};
  chain.select = vi.fn(() => chain);
  chain.from = vi.fn(() => chain);
  chain.leftJoin = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = mockOrderBy;
  return {
    mockSelect: vi.fn(() => chain),
    mockOrderBy,
    mockGetSettings: vi.fn(),
    mockGetMeta: vi.fn(),
    mockLog: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock("../../common/database/connection.js", () => ({
  db: { select: mockSelect, execute: vi.fn() },
}));
vi.mock("../../common/tools/logger.js", () => ({ log: mockLog }));
vi.mock("../../services/v2/anime/file-probe-settings.js", () => ({
  getFileProbeSettings: mockGetSettings,
}));
vi.mock("../../services/v2/anime/file-probe.js", () => ({
  getFileProbeMeta: mockGetMeta,
  isProbeCurrent: (
    probe: { size: number; modified: string; engineVersion: string; status: string },
    index: { size: number; modified: string },
  ) =>
    probe.status !== "failed" &&
    probe.size === index.size &&
    probe.modified === index.modified &&
    probe.engineVersion === "1.66.7",
}));

import {
  AUTO_PROBE_LIMIT,
  probeChangedVideosAfterScan,
  resetFileProbeDripStateForTest,
  runFileProbeDripOnce,
  selectDripCandidates,
} from "../../services/v2/anime/file-probe-jobs.js";

const defaultSettings = {
  autoProbeOnSync: true,
  dripEnabled: true,
  dripIntervalMinutes: 60,
  dripBatchSize: 20,
};

function okMeta(driveId = "D1", path = "/a.mkv"): FileProbeMeta {
  return {
    driveId,
    path,
    size: 100,
    modified: "2026-01-01T00:00:00.000Z",
    container: "mkv",
    durationMs: 1000,
    video: null,
    audio: [],
    subtitles: [],
    status: "ok",
    engine: "mediabunny",
    engineVersion: "1.66.7",
    error: null,
    probedAt: "2026-01-01T00:00:00.000Z",
  };
}

function row(
  path: string,
  overrides: Partial<{
    probeId: number | null;
    probeSize: number | null;
    probeModified: string | null;
    probeStatus: string | null;
    engineVersion: string | null;
    size: number;
    modified: Date | null;
  }> = {},
) {
  const modified = overrides.modified ?? new Date("2026-01-01T00:00:00.000Z");
  const size = overrides.size ?? 100;
  return {
    driveId: "D1",
    path,
    name: path.slice(1),
    size,
    modified,
    probeId: 1,
    probeSize: size,
    probeModified: modified.toISOString(),
    probeStatus: "ok",
    engineVersion: "1.66.7",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetFileProbeDripStateForTest();
  mockGetSettings.mockResolvedValue(defaultSettings);
  mockGetMeta.mockResolvedValue(okMeta());
  mockOrderBy.mockResolvedValue([]);
});

afterEach(() => {
  resetFileProbeDripStateForTest();
});

describe("probeChangedVideosAfterScan", () => {
  it("关闭自动探测时不调用探测，仅统计请求数", async () => {
    mockGetSettings.mockResolvedValue({ ...defaultSettings, autoProbeOnSync: false });

    const result = await probeChangedVideosAfterScan([
      { driveId: "D1", path: "/a.mkv", name: "a.mkv", size: 1, modified: null },
      { driveId: "D1", path: "/a.mkv", name: "a.mkv", size: 1, modified: null },
      { driveId: "D1", path: "/b.txt", name: "b.txt", size: 1, modified: null },
    ]);

    expect(result).toMatchObject({ requested: 1, processed: 0, succeeded: 0, failed: 0 });
    expect(mockGetMeta).not.toHaveBeenCalled();
  });

  it("去重后只探测视频，单个失败只记日志不抛出", async () => {
    mockGetMeta.mockRejectedValueOnce(new Error("drive down"));

    const result = await probeChangedVideosAfterScan([
      { driveId: "D1", path: "/a.mkv", name: "a.mkv", size: 1, modified: null },
      { driveId: "D1", path: "/a.mkv", name: "a.mkv", size: 1, modified: null },
      { driveId: "D1", path: "/b.nfo", name: "b.nfo", size: 1, modified: null },
    ]);

    expect(mockGetMeta).toHaveBeenCalledTimes(1);
    expect(mockGetMeta).toHaveBeenCalledWith("D1", "/a.mkv");
    expect(result).toMatchObject({ requested: 1, processed: 1, succeeded: 0, failed: 1 });
    expect(mockLog.warn).toHaveBeenCalled();
  });

  it("自动探测上限为 100", () => {
    expect(AUTO_PROBE_LIMIT).toBe(100);
  });
});

describe("selectDripCandidates", () => {
  it("跳过已最新探测的文件，保留未探测/失败/过期文件并遵守 limit", async () => {
    mockOrderBy.mockResolvedValue([
      row("/current.mkv"),
      row("/unprobed.mkv", { probeId: null, probeSize: null, probeModified: null, probeStatus: null, engineVersion: null }),
      row("/failed.mkv", { probeStatus: "failed" }),
      row("/stale.mkv", { probeSize: 999 }),
    ]);

    const candidates = await selectDripCandidates(2);

    expect(candidates.map((item) => item.path)).toEqual([
      "/unprobed.mkv",
      "/failed.mkv",
    ]);
  });

  it("全部为最新探测时应返回空数组", async () => {
    mockOrderBy.mockResolvedValue([row("/a.mkv"), row("/b.mkv")]);
    expect(await selectDripCandidates(10)).toEqual([]);
  });
});

describe("runFileProbeDripOnce", () => {
  it("滴灌关闭时不查询数据库", async () => {
    mockGetSettings.mockResolvedValue({ ...defaultSettings, dripEnabled: false });

    const result = await runFileProbeDripOnce(Date.now());

    expect(result.skipped).toBe("disabled");
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("同一轮未结束时再次触发应直接跳过（互斥）", async () => {
    mockOrderBy.mockResolvedValue([row("/a.mkv", { probeId: null })]);
    let resolveProbe!: (value: FileProbeMeta) => void;
    const gate = new Promise<FileProbeMeta>((resolve) => {
      resolveProbe = resolve;
    });
    mockGetMeta.mockReturnValueOnce(gate);

    const first = runFileProbeDripOnce(Date.now());
    await vi.waitFor(() => expect(mockGetMeta).toHaveBeenCalledTimes(1));

    const second = await runFileProbeDripOnce(Date.now());
    expect(second.skipped).toBe("busy");

    resolveProbe(okMeta());
    const firstResult = await first;
    expect(firstResult).toMatchObject({ skipped: null, processed: 1, succeeded: 1 });
  });

  it("未到间隔时间应跳过，到达间隔后再次执行", async () => {
    mockOrderBy.mockResolvedValue([row("/a.mkv", { probeId: null })]);
    const now = Date.now();

    const first = await runFileProbeDripOnce(now);
    expect(first.skipped).toBeNull();
    expect(first.processed).toBe(1);

    const early = await runFileProbeDripOnce(now + 60_000);
    expect(early.skipped).toBe("not_due");

    const later = await runFileProbeDripOnce(now + 61 * 60_000);
    expect(later.skipped).toBeNull();
    expect(later.processed).toBe(1);
  });

  it("应记录最近一轮处理与成功失败数", async () => {
    mockOrderBy.mockResolvedValue([
      row("/a.mkv", { probeId: null }),
      row("/b.mkv", { probeId: null }),
    ]);
    mockGetMeta
      .mockResolvedValueOnce(okMeta("D1", "/a.mkv"))
      .mockRejectedValueOnce(new Error("boom"));

    const result = await runFileProbeDripOnce(Date.now());

    expect(result).toMatchObject({ processed: 2, succeeded: 1, failed: 1 });
    const state = (await import("../../services/v2/anime/file-probe-jobs.js"))
      .getFileProbeDripRunState();
    expect(state.lastRunProcessed).toBe(2);
    expect(state.lastRunSuccess).toBe(1);
    expect(state.lastRunFailed).toBe(1);
    expect(state.lastRunAt).not.toBeNull();
  });
});
