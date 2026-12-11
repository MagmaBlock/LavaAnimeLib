import { describe, expect, it, vi } from "vitest";
import type { AudioTrackInfo, FileProbeMeta, VideoTrackInfo } from "@lavaanime/shared";
import {
  buildCodecSummary,
  buildProbeBadges,
  evaluateMediaCapability,
  type MediaCapabilityEnvironment,
} from "../composables/media-capability";

function video(overrides: Partial<VideoTrackInfo> = {}): VideoTrackInfo {
  return {
    codec: "avc",
    codecString: "avc1.64001e",
    profile: "High",
    bitDepth: 8,
    width: 1920,
    height: 1080,
    ...overrides,
  };
}

function audio(overrides: Partial<AudioTrackInfo> = {}): AudioTrackInfo {
  return {
    codec: "aac",
    codecString: "mp4a.40.2",
    channels: 2,
    language: "jpn",
    default: true,
    ...overrides,
  };
}

function probe(overrides: Partial<FileProbeMeta> = {}): FileProbeMeta {
  return {
    driveId: "D1",
    path: "/anime/ep01.mkv",
    size: 1234,
    modified: "2026-01-01T00:00:00.000Z",
    container: "mkv",
    durationMs: 24 * 60 * 1000,
    video: video(),
    audio: [audio({ codec: "flac", codecString: "flac" })],
    subtitles: [],
    status: "ok",
    engine: "mediabunny",
    engineVersion: "1.66.7",
    error: null,
    probedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function chrome(decodingSupported = true): MediaCapabilityEnvironment {
  return {
    isSafari: false,
    isIOS: false,
    decodingInfo: vi.fn(async () => ({ supported: decodingSupported })),
    canPlayType: vi.fn(() => "maybe"),
  };
}

function safari(decodingSupported = true): MediaCapabilityEnvironment {
  return {
    isSafari: true,
    isIOS: false,
    decodingInfo: vi.fn(async () => ({ supported: decodingSupported })),
    canPlayType: vi.fn(() => "maybe"),
  };
}

async function evaluate(
  inputProbe: FileProbeMeta | null,
  env: MediaCapabilityEnvironment,
  fileName = "anime-ep01.mkv",
  qualityText?: string,
) {
  return evaluateMediaCapability({ probe: inputProbe, fileName, qualityText }, env);
}

describe("evaluateMediaCapability", () => {
  it("Chrome 播放 AVC 8bit + FLAC 的 MKV 应判定支持且不误报音轨", async () => {
    const env = chrome(true);
    const result = await evaluate(probe(), env);

    expect(result.verdict).toBe("supported");
    expect(result.checkedBy).toBe("probe");
    expect(result.container).toBe("mkv");
    expect(result.videoSupported).toBe(true);
    expect(result.audioWarning).toBeNull();
    expect(result.reason).toBeNull();
    expect(result.codecSummary).toBe("H.264 8bit · FLAC");
    expect(result.codecBadges).toEqual(["H.264", "8bit", "FLAC"]);
    expect(env.decodingInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "file",
        video: expect.objectContaining({ contentType: 'video/mp4; codecs="avc1.64001e"' }),
      }),
    );
  });

  it("Safari / iOS 不支持 MKV 容器，应直接判定不支持", async () => {
    for (const env of [safari(true), { ...safari(true), isIOS: true }]) {
      const result = await evaluate(probe(), env);
      expect(result.verdict).toBe("unsupported");
      expect(result.videoSupported).toBe(false);
      expect(result.reason).toContain("MKV");
      expect(env.decodingInfo).not.toHaveBeenCalled();
    }
  });

  it("Hi10P（H.264 10bit）应硬阻断，不能交给浏览器协商", async () => {
    const env = chrome(true);
    const result = await evaluate(
      probe({
        video: video({ bitDepth: 10, profile: "High 10", codecString: "avc1.6e000c" }),
        audio: [audio()],
      }),
      env,
    );

    expect(result.verdict).toBe("unsupported");
    expect(result.reason).toContain("Hi10P");
    expect(env.decodingInfo).not.toHaveBeenCalled();
  });

  it("画面可播但默认 AC3 音轨应给出无声提示", async () => {
    const env = chrome(true);
    const result = await evaluate(
      probe({
        container: "mkv",
        video: video(),
        audio: [audio({ codec: "ac3", codecString: "ac-3", channels: 6, default: true })],
      }),
      env,
    );

    expect(result.verdict).toBe("supported");
    expect(result.videoSupported).toBe(true);
    expect(result.audioWarning).toContain("AC3");
    expect(result.audioWarning).toContain("没有声音");
  });

  it("HEVC 在 Chrome 上解码能力为 false 时应判定不支持", async () => {
    const env = chrome(false);
    const result = await evaluate(
      probe({
        container: "mkv",
        video: video({ codec: "hevc", codecString: "hvc1.2.4.L120.90", profile: "Main 10", bitDepth: 10 }),
        audio: [audio()],
      }),
      env,
    );

    expect(result.verdict).toBe("unsupported");
    expect(result.videoSupported).toBe(false);
    expect(result.reason).toContain("HEVC");
  });

  it("Safari 对 hvc1 封装 HEVC 应可判定支持", async () => {
    const env = safari(true);
    const result = await evaluate(
      probe({
        container: "mp4",
        path: "/anime/ep01.mp4",
        video: video({ codec: "hevc", codecString: "hvc1.2.4.L120.90", profile: "Main 10", bitDepth: 10 }),
        audio: [audio()],
      }),
      env,
      "anime-ep01.mp4",
    );

    expect(result.verdict).toBe("supported");
    expect(result.codecSummary).toBe("HEVC 10bit · AAC");
  });

  it("Safari 对 hev1 封装 HEVC 应提示兼容性风险", async () => {
    const env = safari(true);
    const result = await evaluate(
      probe({
        container: "mp4",
        video: video({ codec: "hevc", codecString: "hev1.2.4.L120.90", bitDepth: 10 }),
        audio: [audio()],
      }),
      env,
      "anime-ep01.mp4",
    );

    expect(result.verdict).toBe("unsupported");
    expect(result.reason).toContain("hev1");
  });

  it("meta 探测失败时应降级用文件名兜底", async () => {
    const chromeResult = await evaluate(
      probe({ status: "failed", error: "boom" }),
      chrome(true),
      "anime-ep01.mkv",
    );
    expect(chromeResult.checkedBy).toBe("filename");
    expect(chromeResult.verdict).toBe("unknown");

    const safariResult = await evaluate(
      probe({ status: "failed", error: "boom" }),
      safari(true),
      "anime-ep01.mkv",
    );
    expect(safariResult.checkedBy).toBe("filename");
    expect(safariResult.verdict).toBe("unsupported");
    expect(safariResult.reason).toContain("MKV");
  });

  it("文件名含 Hi10P 时应在无 meta 的情况下直接阻断", async () => {
    const result = await evaluate(null, chrome(true), "[Group] Anime - 01 [Hi10P].mkv");
    expect(result.verdict).toBe("unsupported");
    expect(result.checkedBy).toBe("filename");
    expect(result.reason).toContain("Hi10P");
  });

  it("探测进行中应保持静默，不用文件名启发式提前误报", async () => {
    const env = chrome(true);
    const result = await evaluateMediaCapability(
      {
        probe: null,
        fileName: "[Group] Anime - 01 [Hi10P].mkv",
        probePending: true,
      },
      env,
    );

    expect(result.checkedBy).toBe("pending");
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toBeNull();
    expect(result.codecSummary).toBeNull();
    expect(env.decodingInfo).not.toHaveBeenCalled();
  });

  it("decodingInfo 异常时应回退到 canPlayType", async () => {
    const supportedEnv: MediaCapabilityEnvironment = {
      isSafari: false,
      isIOS: false,
      decodingInfo: vi.fn(async () => {
        throw new Error("not implemented");
      }),
      canPlayType: vi.fn(() => "probably"),
    };
    const supported = await evaluate(probe({ container: "mp4", video: video() }), supportedEnv, "ep01.mp4");
    expect(supported.verdict).toBe("supported");

    const unsupportedEnv: MediaCapabilityEnvironment = {
      ...supportedEnv,
      canPlayType: vi.fn(() => ""),
    };
    const unsupported = await evaluate(
      probe({ container: "mp4", video: video() }),
      unsupportedEnv,
      "ep01.mp4",
    );
    expect(unsupported.verdict).toBe("unsupported");
    expect(unsupported.reason).toContain("H.264");
  });

  it("没有解码能力接口时应返回 unknown 而不是误判", async () => {
    const env: MediaCapabilityEnvironment = { isSafari: false, isIOS: false };
    const result = await evaluate(probe({ container: "mp4", video: video() }), env, "ep01.mp4");
    expect(result.verdict).toBe("unknown");
    expect(result.reason).toBeNull();
  });

  it("codec summary 在无有效探测结果时应为 null", () => {
    expect(buildCodecSummary(null)).toBeNull();
    expect(buildCodecSummary(probe({ status: "unsupported" }))).toBeNull();
  });

  it("Hi10P 摘要与徽标不应重复出现 10-bit 和 10bit", () => {
    const hi10p = probe({
      video: video({ bitDepth: 10, profile: "High 10", codecString: "avc1.6e000c" }),
      audio: [audio()],
    });

    expect(buildCodecSummary(hi10p)).toBe("H.264 10bit · AAC");
    expect(buildProbeBadges(hi10p)).toEqual(["H.264", "10bit", "AAC"]);
  });
});
