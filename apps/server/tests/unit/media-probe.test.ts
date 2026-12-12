import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PROBE_MAX_REQUESTS,
  ProbeFailure,
  ProbeRangeSource,
} from "../../common/media/range-source.js";
import { ReadRangeError } from "../../common/filesystem/types.js";
import { probeMediaMetadata } from "../../common/media/media-probe.js";

const FIXTURES = path.resolve(import.meta.dirname, "../fixtures/probe");

interface RangeCall {
  start: number;
  end: number | undefined;
  maxBytes: number | undefined;
}

function createFileDriver(filePath: string, status = 206) {
  const calls: RangeCall[] = [];
  const driver = {
    type: "alist",
    list: async () => [],
    getDownloadUrl: () => "",
    readRange: async (_path: string, options: { start: number; end?: number; maxBytes?: number }) => {
      calls.push({ start: options.start, end: options.end, maxBytes: options.maxBytes });
      const stat = await fs.stat(filePath);
      const start = options.start;
      const end = Math.min(options.end ?? stat.size - 1, stat.size - 1);
      const length = Math.max(0, end - start + 1);
      const handle = await fs.open(filePath, "r");
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      await handle.close();

      if (status !== 206) {
        return {
          data: buffer.subarray(0, bytesRead),
          start: 0,
          end: bytesRead - 1,
          totalSize: stat.size,
          status,
          truncated: false,
        };
      }

      return {
        data: buffer.subarray(0, bytesRead),
        start,
        end: start + bytesRead - 1,
        totalSize: stat.size,
        status: 206,
        truncated: false,
      };
    },
  };
  return { driver, calls };
}

async function probeFixture(name: string) {
  const filePath = path.join(FIXTURES, name);
  const { driver, calls } = createFileDriver(filePath);
  const size = (await fs.stat(filePath)).size;
  const source = await ProbeRangeSource.open(driver as never, "/test/file", size);
  const result = await probeMediaMetadata(source);
  const fetched = calls.reduce((sum, call) => {
    const end = call.end == null ? size - 1 : Math.min(call.end, size - 1);
    return sum + Math.max(0, end - call.start + 1);
  }, 0);
  return { result, calls, fetched };
}

describe("probeMediaMetadata", () => {
  it("MKV 头部 256KB 即可解析 AVC 8bit + FLAC，且只发 1 次请求", async () => {
    const { result, calls } = await probeFixture("avc-flac.mkv");

    expect(calls).toHaveLength(1);
    expect(calls[0].start).toBe(0);
    expect(calls[0].end).toBe(256 * 1024 - 1);
    expect(result.container).toBe("mkv");
    expect(result.video).toMatchObject({
      codec: "avc",
      codecString: "avc1.64000c",
      profile: "High",
      bitDepth: 8,
      width: 320,
      height: 180,
    });
    expect(result.audio[0]).toMatchObject({ codec: "flac", codecString: "fLaC" });
    expect(result.status).toBe("ok");
  });

  it("Hi10P（H.264 10bit）应识别为 bitDepth 10 / High 10", async () => {
    const { result } = await probeFixture("hi10p-aac.mkv");

    expect(result.video?.codec).toBe("avc");
    expect(result.video?.bitDepth).toBe(10);
    expect(result.video?.profile).toBe("High 10");
  });

  it("HEVC 10bit 应产出 hvc1 codec string 与 10bit", async () => {
    const { result } = await probeFixture("hevc10-aac.mkv");

    expect(result.video?.codec).toBe("hevc");
    expect(result.video?.codecString).toMatch(/^hvc1\./);
    expect(result.video?.bitDepth).toBe(10);
    expect(result.video?.profile).toBe("Main 10");
  });

  it("AC3 默认音轨应被识别", async () => {
    const { result } = await probeFixture("avc-ac3.mkv");

    expect(result.audio[0]).toMatchObject({ codec: "ac3", codecString: "ac-3" });
  });

  it("faststart MP4 的 moov 在头部，只需 1 次请求", async () => {
    const { result, calls } = await probeFixture("avc-aac-faststart.mp4");

    expect(calls).toHaveLength(1);
    expect(result.container).toBe("mp4");
    expect(result.video?.codecString).toBe("avc1.64001e");
    expect(result.audio[0]?.codecString).toBe("mp4a.40.2");
  });

  it("非 faststart MP4 先读 256KB 头部，再按需读取尾部 moov（<=1MB）", async () => {
    const { result, calls, fetched } = await probeFixture("avc-aac-nonfaststart.mp4");
    const size = (await fs.stat(path.join(FIXTURES, "avc-aac-nonfaststart.mp4"))).size;

    expect(result.container).toBe("mp4");
    expect(result.video?.codecString).toBe("avc1.64001e");
    expect(calls.length).toBe(2);
    expect(calls[0]).toMatchObject({ start: 0, end: 256 * 1024 - 1 });
    expect(calls[1].start).toBeGreaterThan(256 * 1024);
    expect(calls[1].start).toBeLessThan(size);
    expect(fetched).toBeLessThanOrEqual(256 * 1024 + 1024 * 1024);
  });

  it("上游忽略 Range 返回 200 时应判定 unsupported", async () => {
    const filePath = path.join(FIXTURES, "avc-aac-faststart.mp4");
    const { driver } = createFileDriver(filePath, 200);
    const size = (await fs.stat(filePath)).size;

    await expect(ProbeRangeSource.open(driver as never, "/test/file", size)).rejects.toMatchObject({
      kind: "unsupported",
      code: "no_range_support",
    });
  });

  it("范围请求次数超过上限时应判定 unsupported", async () => {
    const driver = {
      type: "alist",
      list: async () => [],
      getDownloadUrl: () => "",
      readRange: async (_path: string, options: { start: number }) => ({
        data: Buffer.from([1]),
        start: options.start,
        end: options.start,
        totalSize: 100 * 1024 * 1024,
        status: 206,
        truncated: false,
      }),
    };

    const source = await ProbeRangeSource.open(driver as never, "/test/file", 100 * 1024 * 1024);
    for (let index = 1; index < PROBE_MAX_REQUESTS; index++) {
      const offset = index * 1024 * 1024;
      await source.read(offset, offset + 1);
    }
    const offset = PROBE_MAX_REQUESTS * 1024 * 1024;
    await expect(source.read(offset, offset + 1)).rejects.toBeInstanceOf(ProbeFailure);
  });
});

describe("readRange 瞬时故障重试", () => {
  const buffer = Buffer.alloc(1024 * 1024, 7);

  function createFlakyDriver(errorFactory: (attempt: number) => Error | null) {
    let attempts = 0;
    const driver = {
      type: "alist",
      list: async () => [],
      getDownloadUrl: () => "",
      readRange: async (
        _path: string,
        options: { start: number; end?: number },
      ) => {
        attempts += 1;
        const error = errorFactory(attempts);
        if (error) throw error;
        const start = options.start;
        const end = Math.min(options.end ?? buffer.length - 1, buffer.length - 1);
        return {
          data: buffer.subarray(start, end + 1),
          start,
          end,
          totalSize: buffer.length,
          status: 206,
          truncated: false,
        };
      },
    };
    return { driver, getAttempts: () => attempts };
  }

  it.each([500, 429])("首次 HTTP %i 后自动重试一次并成功", async (status) => {
    const { driver, getAttempts } = createFlakyDriver((attempt) =>
      attempt === 1 ? new ReadRangeError("HTTP_ERROR", `上游返回 HTTP ${status}`) : null,
    );

    const source = await ProbeRangeSource.open(driver as never, "/test/file", buffer.length);
    expect(source.size).toBe(buffer.length);
    expect(getAttempts()).toBe(2);
  });

  it("非瞬时 404 不应重试", async () => {
    const { driver, getAttempts } = createFlakyDriver(() =>
      new ReadRangeError("HTTP_ERROR", "上游返回 HTTP 404"),
    );

    await expect(
      ProbeRangeSource.open(driver as never, "/test/file", buffer.length),
    ).rejects.toMatchObject({ kind: "failed" });
    expect(getAttempts()).toBe(1);
  });
});
