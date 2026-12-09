import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextFunction, Request, Response } from "express";

const corsConfig = vi.hoisted(() => ({
  allowedOrigins: ["*"] as string[],
}));

vi.mock("../../common/env.js", () => ({
  default: { cors: corsConfig },
}));

import configHeaders from "../../middleware/preprocess/headers.js";

function createRes() {
  const res = {
    set: vi.fn(),
    status: vi.fn(),
    end: vi.fn(),
  };
  res.status.mockReturnValue(res);
  return res;
}

function run(origin?: string, method = "GET") {
  const req = { headers: origin ? { origin } : {}, method } as unknown as Request;
  const res = createRes();
  const next = vi.fn() as unknown as NextFunction;
  configHeaders(req, res as unknown as Response, next);
  return { res, next };
}

beforeEach(() => {
  corsConfig.allowedOrigins = ["*"];
});

describe("configHeaders", () => {
  it("未配置名单时允许任何来源", () => {
    const { res, next } = run("https://any.example.com");

    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({ "Access-Control-Allow-Origin": "*" })
    );
    expect(next).toHaveBeenCalledOnce();
  });

  it("配置名单后只放行名单内的来源", () => {
    corsConfig.allowedOrigins = ["https://a.example.com", "https://b.example.com"];

    const allowed = run("https://A.example.com");
    expect(allowed.res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        "Access-Control-Allow-Origin": "https://A.example.com",
        Vary: "Origin",
      })
    );
    expect(allowed.next).toHaveBeenCalledOnce();
  });

  it("名单外来源不返回任何 CORS 放行头", () => {
    corsConfig.allowedOrigins = ["https://a.example.com"];

    const { res, next } = run("https://evil.example.com");

    expect(res.set).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });

  it("名单内来源的预检请求直接返回 200", () => {
    corsConfig.allowedOrigins = ["https://a.example.com"];

    const { res, next } = run("https://a.example.com", "OPTIONS");

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.end).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });

  it("名单外来源的预检请求不返回放行头", () => {
    corsConfig.allowedOrigins = ["https://a.example.com"];

    const { res, next } = run("https://evil.example.com", "OPTIONS");

    expect(res.set).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(next).not.toHaveBeenCalled();
  });
});
