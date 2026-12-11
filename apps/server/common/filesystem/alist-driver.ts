import crypto from "node:crypto";
import axios, { type AxiosInstance } from "axios";
import type {
  FileSystemDriver,
  FileSystemEntry,
  ListOptions,
  ReadRangeOptions,
  ReadRangeResult,
} from "./types.js";
import { ReadRangeError } from "./types.js";
import type { AlistDriveConfig } from "@lavaanime/shared";

const READ_RANGE_HARD_CAP = 4 * 1024 * 1024;
const READ_RANGE_DEFAULT_TIMEOUT = 5000;

interface AlistApiFile {
  name: string;
  size: number;
  modified: string;
  is_dir: boolean;
}

interface AlistApiResponse {
  code: number;
  message: string;
  data: {
    content: AlistApiFile[] | null;
  };
}

export class AlistDriver implements FileSystemDriver {
  readonly type = "alist";

  private client: AxiosInstance;
  private rootPath: string;
  private password: string;
  private token: string;
  private signExpireHours: number;
  private host: string;

  constructor(config: AlistDriveConfig) {
    this.client = axios.create({ baseURL: config.host });
    this.rootPath = ensureLeadingSlash(config.path);
    this.password = config.password ?? "";
    this.token = config.token ?? "";
    this.signExpireHours = config.signExpireHours ?? 0;
    this.host = config.host;
  }

  async list(normalizedPath: string, options?: ListOptions): Promise<FileSystemEntry[]> {
    const physicalPath = joinPaths(this.rootPath, normalizedPath).replace(/\/+/g, "/");

    const result = await this.client.post<AlistApiResponse>("/api/fs/list", {
      path: physicalPath,
      password: this.password,
      page: options?.page ?? 1,
      per_page: options?.pageSize ?? 0,
    });

    if (result.data.code !== 200) {
      if (result.data.code === 500 && result.data.message.includes("not found")) {
        return [];
      }
      throw new Error(`AList API 错误: ${result.data.message}`);
    }

    return (result.data.data.content ?? []).map((file) => {
      const physicalEntryPath = joinPaths(physicalPath, file.name).replace(/\/+/g, "/");
      const normalizedEntryPath = stripPrefix(physicalEntryPath, this.rootPath) || "/";
      return {
        name: file.name,
        path: normalizedEntryPath,
        type: file.is_dir ? "dir" : "file",
        size: file.size,
        modified: file.modified,
      };
    });
  }

  getDownloadUrl(entry: FileSystemEntry, endpointBaseUrl: string): string {
    if (!endpointBaseUrl) {
      return "";
    }
    const url = new URL(endpointBaseUrl);
    url.pathname = joinPaths("/d", this.rootPath, entry.path);
    const sign = this.generateSign(entry.path);
    if (sign) {
      url.searchParams.set("sign", sign);
    }
    return url.toString();
  }

  /**
   * 服务端内部按需读取文件片段。URL 只由本驱动的 host/rootPath 和归一化路径复算，
   * 不接受调用方传入的任意 URL，避免 SSRF。
   */
  async readRange(normalizedPath: string, options: ReadRangeOptions): Promise<ReadRangeResult> {
    const start = Math.max(0, Math.floor(options.start));
    const maxBytes = Math.min(
      READ_RANGE_HARD_CAP,
      Math.max(1, Math.floor(options.maxBytes ?? READ_RANGE_HARD_CAP)),
    );
    const requestedEnd = options.end == null ? null : Math.floor(options.end);
    if (requestedEnd != null && requestedEnd < start) {
      throw new ReadRangeError("INVALID_RANGE", "非法的 Range 请求区间");
    }

    const url = this.buildDirectUrl(normalizedPath);
    const timeoutMs = Math.max(1, options.timeoutMs ?? READ_RANGE_DEFAULT_TIMEOUT);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      let response: Response;
      try {
        response = await fetch(url, {
          method: "GET",
          headers: {
            // Node fetch 会为带 Range 的请求自动补上 accept-encoding: identity，
            // 手动再设一次会被拼接成 "identity, identity"。
            Range: `bytes=${start}-${requestedEnd == null ? "" : requestedEnd}`,
          },
          redirect: "follow",
          signal: controller.signal,
        });
      } catch (error) {
        if (timedOut) {
          throw new ReadRangeError("TIMEOUT", `读取文件片段超时（${timeoutMs}ms）`);
        }
        throw new ReadRangeError(
          "NETWORK_ERROR",
          `请求文件片段失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }

      if (response.status !== 206 && response.status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        throw new ReadRangeError("HTTP_ERROR", `上游返回 HTTP ${response.status}`);
      }

      const contentRange = parseContentRange(response.headers.get("content-range"));
      const effectiveStart = response.status === 206 ? contentRange?.start ?? start : 0;
      const data = await readBodyWithCap(response, maxBytes, controller, () => timedOut);

      return {
        data,
        start: effectiveStart,
        end: effectiveStart + data.length - 1,
        totalSize:
          contentRange?.totalSize ??
          (response.status === 200 ? parseContentLength(response.headers.get("content-length")) : null),
        status: response.status,
        truncated: data.length >= maxBytes && requestedEnd == null,
      };
    } catch (error) {
      if (error instanceof ReadRangeError) throw error;
      if (timedOut) {
        throw new ReadRangeError("TIMEOUT", `读取文件片段超时（${timeoutMs}ms）`);
      }
      throw new ReadRangeError(
        "NETWORK_ERROR",
        `读取文件片段失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private buildDirectUrl(normalizedPath: string): string {
    const url = new URL(this.host);
    url.pathname = joinPaths("/d", this.rootPath, normalizedPath);
    const sign = this.generateSign(normalizedPath);
    if (sign) {
      url.searchParams.set("sign", sign);
    }
    return url.toString();
  }

  generateSign(normalizedPath: string): string {
    if (!this.token) {
      return "";
    }
    const physicalPath = joinPaths(this.rootPath, normalizedPath).replace(/\/+/g, "/");
    const expire = this.signExpireHours > 0
      ? Math.floor(Date.now() / 1000) + this.signExpireHours * 3600
      : 0;
    const data = `${physicalPath}:${expire}`;
    const hmac = crypto.createHmac("sha256", this.token).update(data).digest();
    const signature = Buffer.from(hmac)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    return `${signature}:${expire}`;
  }
}

function parseContentRange(
  header: string | null,
): { start: number; end: number; totalSize: number | null } | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    totalSize: match[3] === "*" ? null : Number(match[3]),
  };
}

function parseContentLength(header: string | null): number | null {
  if (!header) return null;
  const value = Number(header);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

async function readBodyWithCap(
  response: Response,
  maxBytes: number,
  controller: AbortController,
  isTimedOut: () => boolean,
): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remain = maxBytes - total;
      const slice = value.byteLength > remain ? value.subarray(0, remain) : value;
      chunks.push(Buffer.from(slice));
      total += slice.byteLength;

      if (slice.byteLength < value.byteLength) {
        // 达到硬上限，立即停止读取，不再消费上游剩余数据
        controller.abort();
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } catch (error) {
    if (isTimedOut()) {
      throw new ReadRangeError("TIMEOUT", "读取文件片段超时");
    }
    throw new ReadRangeError(
      "NETWORK_ERROR",
      `读取文件片段失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return Buffer.concat(chunks, total);
}

function ensureLeadingSlash(p: string): string {
  return p.startsWith("/") ? p : `/${p}`;
}

function joinPaths(...segments: string[]): string {
  const cleaned = segments
    .map((s) => s.replace(/^\/+|\/+$/g, ""))
    .filter((s) => s.length > 0);
  const hasLeadingSlash = segments.some((s) => s.startsWith("/"));
  return (hasLeadingSlash ? "/" : "") + cleaned.join("/");
}

function stripPrefix(fullPath: string, prefix: string): string {
  const normalizedPrefix = prefix.replace(/\/+$/, "");
  if (fullPath === normalizedPrefix) return "/";
  if (fullPath.startsWith(normalizedPrefix + "/")) {
    return fullPath.slice(normalizedPrefix.length);
  }
  return fullPath;
}
