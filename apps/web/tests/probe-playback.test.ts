import { describe, expect, it } from "vitest";
import type { FileProbeMeta } from "@lavaanime/shared";
import type { MediaCapabilityResult } from "../composables/media-capability";
import {
  buildPlayerFatalReason,
  createProbeRequestGuard,
  deriveProbeUiState,
} from "../composables/probe-playback";

function probe(status: FileProbeMeta["status"]): FileProbeMeta {
  return {
    driveId: "D1",
    path: "/ep01.mkv",
    size: 1,
    modified: "2026-01-01T00:00:00.000Z",
    container: "mkv",
    durationMs: 1000,
    video: null,
    audio: [],
    subtitles: [],
    status,
    engine: "mediabunny",
    engineVersion: "1.66.7",
    error: null,
    probedAt: "2026-01-01T00:00:00.000Z",
  };
}

function capability(overrides: Partial<MediaCapabilityResult> = {}): MediaCapabilityResult {
  return {
    verdict: "unknown",
    checkedBy: "probe",
    container: "mkv",
    videoSupported: null,
    audioWarning: null,
    reason: null,
    codecBadges: [],
    codecSummary: null,
    ...overrides,
  };
}

describe("deriveProbeUiState", () => {
  it("有效探测结果优先进入 ready", () => {
    expect(deriveProbeUiState(probe("ok"), true)).toBe("ready");
    expect(deriveProbeUiState(probe("partial"), false)).toBe("ready");
  });

  it("探测失败/不支持进入 failed", () => {
    expect(deriveProbeUiState(probe("failed"), false)).toBe("failed");
    expect(deriveProbeUiState(probe("unsupported"), true)).toBe("failed");
  });

  it("请求进行中为 probing，无请求且无结果为 idle", () => {
    expect(deriveProbeUiState(null, true)).toBe("probing");
    expect(deriveProbeUiState(undefined, true)).toBe("probing");
    expect(deriveProbeUiState(null, false)).toBe("idle");
  });
});

describe("createProbeRequestGuard", () => {
  it("只有最后一次请求的序号有效，旧回调会被丢弃", () => {
    const guard = createProbeRequestGuard();
    const first = guard.begin();
    const second = guard.begin();

    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);

    guard.begin();
    expect(guard.isCurrent(second)).toBe(false);
  });
});

describe("buildPlayerFatalReason", () => {
  it("没有精确结论时给出通用编码提示", () => {
    expect(buildPlayerFatalReason(null)).toEqual({
      reason: expect.stringContaining("当前浏览器不支持"),
      precise: false,
    });
    expect(buildPlayerFatalReason(capability({ verdict: "supported" }))).toEqual({
      reason: expect.stringContaining("当前浏览器不支持"),
      precise: false,
    });
  });

  it("探测得出具体不支持原因时返回精确提示，供迟到结果细化", () => {
    const generic = buildPlayerFatalReason(null);
    const precise = buildPlayerFatalReason(
      capability({
        verdict: "unsupported",
        reason: "此视频为 H.264 10-bit（Hi10P）编码，主流浏览器无法解码。",
      }),
    );

    expect(precise.precise).toBe(true);
    expect(precise.reason).toContain("Hi10P");
    expect(precise.reason).not.toBe(generic.reason);
  });
});
