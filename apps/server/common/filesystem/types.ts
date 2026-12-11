export interface FileSystemEntry {
  name: string;
  /** 归一化路径，由 Driver 剥离连接配置 rootPath 前缀后返回 */
  path: string;
  type: "file" | "dir";
  size: number;
  modified: string;
}

export interface ListOptions {
  page?: number;
  pageSize?: number;
}

export interface ReadRangeOptions {
  /** 起始字节（含） */
  start: number;
  /** 结束字节（含）；不传表示读到文件末尾（仍受 maxBytes 限制） */
  end?: number;
  /** 本次最多读取字节数，默认 4MB 且不允许超过硬上限 */
  maxBytes?: number;
  /** 超时毫秒数，默认 5000 */
  timeoutMs?: number;
}

export interface ReadRangeResult {
  data: Buffer;
  /** 实际返回的起始字节 */
  start: number;
  /** 实际返回的结束字节（含） */
  end: number;
  /** 上游给出的文件总大小；无法解析时为 null */
  totalSize: number | null;
  /** 上游 HTTP 状态码，正常 Range 请求应为 206 */
  status: number;
  /** 是否因 maxBytes 限制主动截断 */
  truncated: boolean;
}

export class ReadRangeError extends Error {
  readonly code: "TIMEOUT" | "HTTP_ERROR" | "NETWORK_ERROR" | "INVALID_RANGE";

  constructor(code: ReadRangeError["code"], message: string) {
    super(message);
    this.name = "ReadRangeError";
    this.code = code;
  }
}

export interface FileSystemDriver {
  readonly type: string;
  list(path: string, options?: ListOptions): Promise<FileSystemEntry[]>;
  getDownloadUrl(entry: FileSystemEntry, endpointBaseUrl: string): string;
  readRange?(path: string, options: ReadRangeOptions): Promise<ReadRangeResult>;
}
