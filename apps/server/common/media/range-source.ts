import type { FileSystemDriver } from "../filesystem/types.js";
import { ReadRangeError } from "../filesystem/types.js";

export const PROBE_HEAD_BYTES = 256 * 1024;
export const PROBE_TAIL_BYTES = 1024 * 1024;
export const PROBE_HARD_CAP = 4 * 1024 * 1024;
export const PROBE_MAX_REQUESTS = 4;
export const PROBE_RANGE_TIMEOUT_MS = 5000;

export type ProbeFailureKind = "unsupported" | "failed";

export class ProbeFailure extends Error {
  readonly kind: ProbeFailureKind;
  readonly code: string;

  constructor(kind: ProbeFailureKind, code: string, message: string) {
    super(message);
    this.name = "ProbeFailure";
    this.kind = kind;
    this.code = code;
  }
}

interface Segment {
  start: number;
  end: number;
  data: Buffer;
}

/**
 * 以最少 Range 请求支撑 MediaBunny 的随机读取：
 * 首次读头 256KB，之后按需读取尾部/缺口，单文件累计最多 4 次请求、4MB 数据。
 */
export class ProbeRangeSource {
  readonly size: number;

  private readonly driver: FileSystemDriver;
  private readonly path: string;
  private readonly segments: Segment[] = [];
  private readonly headData: Buffer;
  private requestCount = 1;
  private fetchedBytes: number;
  private lock: Promise<unknown> = Promise.resolve();

  private constructor(
    driver: FileSystemDriver,
    path: string,
    size: number,
    head: Segment,
    fetchedBytes: number,
  ) {
    this.driver = driver;
    this.path = path;
    this.size = size;
    this.headData = head.data;
    this.segments.push(head);
    this.fetchedBytes = fetchedBytes;
  }

  /** 首次 256KB 头部数据，供 Matroska 字幕轨道等轻量扫描复用 */
  getHeadBytes(): Buffer {
    return this.headData;
  }

  static async open(
    driver: FileSystemDriver,
    path: string,
    sizeHint: number,
  ): Promise<ProbeRangeSource> {
    if (!driver.readRange) {
      throw new ProbeFailure("unsupported", "driver_no_range", "当前存储驱动不支持分片读取");
    }

    let result;
    try {
      result = await driver.readRange(path, {
        start: 0,
        end: PROBE_HEAD_BYTES - 1,
        maxBytes: PROBE_HEAD_BYTES,
        timeoutMs: PROBE_RANGE_TIMEOUT_MS,
      });
    } catch (error) {
      throw toProbeFailure(error);
    }

    if (result.status !== 206) {
      throw new ProbeFailure("unsupported", "no_range_support", "上游不支持 HTTP Range 分片读取");
    }

    const totalSize = result.totalSize ?? (sizeHint > 0 ? sizeHint : null);
    if (totalSize == null || totalSize <= 0) {
      throw new ProbeFailure("unsupported", "unknown_size", "无法获取文件大小");
    }
    if (result.data.length === 0) {
      throw new ProbeFailure("failed", "empty_head", "文件头部读取为空");
    }

    return new ProbeRangeSource(
      driver,
      path,
      totalSize,
      {
        start: result.start,
        end: result.start + result.data.length - 1,
        data: result.data,
      },
      result.data.length,
    );
  }

  async read(start: number, end: number): Promise<Uint8Array> {
    if (end <= start) return new Uint8Array(0);
    const from = Math.max(0, Math.floor(start));
    const to = Math.min(this.size, Math.floor(end));
    if (to <= from) return new Uint8Array(0);

    await this.ensureRange(from, to - 1);

    const output = Buffer.allocUnsafe(to - from);
    for (const segment of this.segments) {
      const overlapStart = Math.max(from, segment.start);
      const overlapEnd = Math.min(to - 1, segment.end);
      if (overlapStart > overlapEnd) continue;
      segment.data.copy(
        output,
        overlapStart - from,
        overlapStart - segment.start,
        overlapEnd - segment.start + 1,
      );
    }
    return output;
  }

  private ensureRange(start: number, end: number): Promise<void> {
    const run = () => this.ensureRangeLocked(start, end);
    const next = this.lock.then(run, run);
    this.lock = next.catch(() => undefined);
    return next;
  }

  private async ensureRangeLocked(start: number, end: number): Promise<void> {
    while (true) {
      const gap = this.findGap(start, end);
      if (!gap) return;

      if (this.requestCount >= PROBE_MAX_REQUESTS) {
        throw new ProbeFailure("unsupported", "range_request_limit", "探测所需分片请求过多");
      }
      const remaining = PROBE_HARD_CAP - this.fetchedBytes;
      const gapLength = gap.end - gap.start + 1;
      if (remaining <= 0 || gapLength > remaining) {
        throw new ProbeFailure("unsupported", "range_byte_limit", "探测所需数据超过 4MB 上限");
      }

      const windowSize = Math.max(PROBE_TAIL_BYTES, gapLength);
      const fetchStart = gap.start;
      const fetchEnd = Math.min(this.size - 1, fetchStart + Math.min(windowSize, remaining) - 1);
      if (fetchEnd < gap.end) {
        throw new ProbeFailure("unsupported", "range_byte_limit", "探测所需数据超过 4MB 上限");
      }

      this.requestCount += 1;
      let result;
      try {
        result = await this.driver.readRange!(this.path, {
          start: fetchStart,
          end: fetchEnd,
          maxBytes: Math.min(fetchEnd - fetchStart + 1, remaining),
          timeoutMs: PROBE_RANGE_TIMEOUT_MS,
        });
      } catch (error) {
        throw toProbeFailure(error);
      }

      if (result.status !== 206) {
        throw new ProbeFailure("unsupported", "no_range_support", "上游不支持 HTTP Range 分片读取");
      }
      if (result.totalSize != null && result.totalSize !== this.size) {
        throw new ProbeFailure("failed", "size_changed", "探测期间文件大小发生变化");
      }
      if (result.data.length === 0) {
        throw new ProbeFailure("failed", "empty_range", "读取文件分片为空");
      }

      this.fetchedBytes += result.data.length;
      this.segments.push({
        start: result.start,
        end: result.start + result.data.length - 1,
        data: result.data,
      });
      this.segments.sort((a, b) => a.start - b.start);
    }
  }

  private findGap(start: number, end: number): { start: number; end: number } | null {
    let cursor = start;
    for (const segment of this.segments) {
      if (segment.end < cursor) continue;
      if (segment.start > cursor) return { start: cursor, end: Math.min(segment.start - 1, end) };
      cursor = Math.max(cursor, segment.end + 1);
      if (cursor > end) return null;
    }
    return cursor <= end ? { start: cursor, end } : null;
  }
}

function toProbeFailure(error: unknown): ProbeFailure {
  if (error instanceof ProbeFailure) return error;
  if (error instanceof ReadRangeError) {
    if (error.code === "TIMEOUT") {
      return new ProbeFailure("failed", "range_timeout", error.message);
    }
    return new ProbeFailure("failed", "range_read_error", error.message);
  }
  return new ProbeFailure(
    "failed",
    "range_read_error",
    error instanceof Error ? error.message : String(error),
  );
}
