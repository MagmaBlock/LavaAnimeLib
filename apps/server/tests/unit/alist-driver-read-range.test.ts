import http from "node:http";
import { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AlistDriver } from "../../common/filesystem/alist-driver.js";
import { ReadRangeError } from "../../common/filesystem/types.js";

const payload = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 251));
let server: http.Server;
let baseUrl: string;
let lastRange: string | undefined;
let lastAcceptEncoding: string | undefined;
let lastUrl = "";
let mode: "range" | "full" | "error" | "slow" = "range";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    lastUrl = req.url ?? "";
    lastRange = req.headers.range;
    lastAcceptEncoding = req.headers["accept-encoding"] as string | undefined;

    if (mode === "error") {
      res.statusCode = 500;
      res.end("boom");
      return;
    }
    if (mode === "slow") {
      setTimeout(() => {
        res.statusCode = 206;
        res.setHeader("Content-Range", `bytes 0-0/${payload.length}`);
        res.end(payload.subarray(0, 1));
      }, 200);
      return;
    }
    if (mode === "full") {
      res.statusCode = 200;
      res.setHeader("Content-Length", String(payload.length));
      res.end(payload);
      return;
    }

    const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), payload.length - 1) : payload.length - 1;
    const chunk = payload.subarray(start, end + 1);
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${payload.length}`);
    res.setHeader("Content-Length", String(chunk.length));
    res.end(chunk);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function createDriver(token?: string) {
  return new AlistDriver({
    host: baseUrl,
    path: "/root",
    password: "",
    token,
    signExpireHours: 0,
  });
}

describe("AlistDriver.readRange", () => {
  it("按 Range 读取并解析 Content-Range 总大小", async () => {
    mode = "range";
    const driver = createDriver();
    const result = await driver.readRange("/dir/file mkv.mkv", { start: 10, end: 19 });

    expect(lastRange).toBe("bytes=10-19");
    expect(lastAcceptEncoding).toBe("identity");
    expect(result.status).toBe(206);
    expect(result.start).toBe(10);
    expect(result.end).toBe(19);
    expect(result.totalSize).toBe(payload.length);
    expect(result.data).toEqual(payload.subarray(10, 20));
  });

  it("带 token 时应附带服务端复算的签名参数", async () => {
    mode = "range";
    const driver = createDriver("secret");

    await driver.readRange("/dir/ep.mkv", { start: 0, end: 0 });

    expect(lastUrl).toContain("sign=");
    expect(decodeURIComponent(lastUrl)).toContain("/d/root/dir/ep.mkv");
  });

  it("上游返回 200 全量时应标记 status=200 且不无限读取", async () => {
    mode = "full";
    const driver = createDriver();
    const result = await driver.readRange("/dir/full.mkv", {
      start: 0,
      end: 1023,
      maxBytes: 1024,
    });

    expect(result.status).toBe(200);
    expect(result.data.length).toBeLessThanOrEqual(1024);
  });

  it("超时应抛出 TIMEOUT", async () => {
    mode = "slow";
    const driver = createDriver();

    await expect(
      driver.readRange("/dir/slow.mkv", { start: 0, end: 0, timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("非 2xx/206 状态应抛出 HTTP_ERROR", async () => {
    mode = "error";
    const driver = createDriver();

    await expect(
      driver.readRange("/dir/error.mkv", { start: 0, end: 0 }),
    ).rejects.toBeInstanceOf(ReadRangeError);
  });
});
