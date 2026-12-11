import type { AudioTrackInfo, FileProbeMeta, VideoTrackInfo } from "@lavaanime/shared";

export type MediaVerdict = "supported" | "unsupported" | "unknown";

export interface MediaCapabilityEnvironment {
  isSafari: boolean;
  isIOS: boolean;
  canPlayType?: (mime: string) => string;
  decodingInfo?: (config: DecodingInfoConfig) => Promise<{ supported: boolean }>;
}

export interface DecodingInfoConfig {
  type: "file";
  video?: {
    contentType: string;
    width: number;
    height: number;
    bitrate: number;
    framerate: number;
  };
  audio?: {
    contentType: string;
    channels: number;
    sampleRate: number;
    bitrate: number;
  };
}

export interface MediaCapabilityInput {
  probe: FileProbeMeta | null;
  fileName: string;
  noBrowser?: boolean;
  qualityText?: string;
  /** 探测请求仍在进行中；此时不能使用文件名启发式，避免先闪一下误报再消失 */
  probePending?: boolean;
}

export interface MediaCapabilityResult {
  verdict: MediaVerdict;
  checkedBy: "probe" | "filename" | "pending";
  container: string | null;
  videoSupported: boolean | null;
  audioWarning: string | null;
  reason: string | null;
  codecBadges: string[];
  codecSummary: string | null;
}

export function createBrowserEnvironment(): MediaCapabilityEnvironment {
  if (typeof navigator === "undefined") {
    return { isSafari: false, isIOS: false };
  }

  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && (navigator as { maxTouchPoints?: number }).maxTouchPoints! > 1);
  const isSafari = /Safari\//.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/.test(ua);

  const mediaCapabilities = (
    navigator as Navigator & {
      mediaCapabilities?: {
        decodingInfo: (config: DecodingInfoConfig) => Promise<{ supported: boolean }>;
      };
    }
  ).mediaCapabilities;

  return {
    isSafari,
    isIOS,
    canPlayType:
      typeof document !== "undefined"
        ? (mime) => document.createElement("video").canPlayType(mime)
        : undefined,
    decodingInfo: mediaCapabilities
      ? (config) => mediaCapabilities.decodingInfo(config)
      : undefined,
  };
}

export async function evaluateMediaCapability(
  input: MediaCapabilityInput,
  env: MediaCapabilityEnvironment,
): Promise<MediaCapabilityResult> {
  const probe = input.probe?.status === "ok" || input.probe?.status === "partial"
    ? input.probe
    : null;
  const container =
    probe?.container ?? inferContainer(input.fileName, input.noBrowser);
  const codecBadges = buildCodecBadges(probe);

  if (!probe) {
    if (input.probePending) {
      return {
        verdict: "unknown",
        checkedBy: "pending",
        container,
        videoSupported: null,
        audioWarning: null,
        reason: null,
        codecBadges,
        codecSummary: null,
      };
    }
    return evaluateFromFilename(input, env, container, codecBadges);
  }

  if (container === "mkv" && (env.isSafari || env.isIOS)) {
    return unsupported(
      "Safari / iOS 不支持 MKV 容器，请切换其他片源或使用外部播放器。",
      container,
      codecBadges,
    );
  }

  const video = probe.video;
  if (!video) {
    return unsupported("未能识别视频轨道，请切换其他片源。", container, codecBadges);
  }

  if (video.codec === "prores") {
    return unsupported("ProRes 编码无法在浏览器中播放，请使用外部播放器。", container, codecBadges);
  }

  if (video.codec === "avc" && video.bitDepth != null && video.bitDepth > 8) {
    return unsupported(
      "此视频为 H.264 10-bit（Hi10P）编码，主流浏览器无法解码，请切换其他片源或使用外部播放器。",
      container,
      codecBadges,
    );
  }

  if (
    env.isSafari &&
    video.codec === "hevc" &&
    /^hev1\./i.test(video.codecString)
  ) {
    return unsupported(
      "此视频使用 HEVC（hev1）封装，Safari 兼容性较差，请切换其他片源或使用外部播放器。",
      container,
      codecBadges,
    );
  }

  const videoSupported = await checkVideoSupport(video, container, env);
  if (videoSupported === false) {
    return unsupported(
      `当前浏览器不支持 ${videoLabel(video)} 视频编码，请切换其他片源或使用外部播放器。`,
      container,
      codecBadges,
    );
  }

  const audioWarning = await checkAudioSupport(probe.audio, env);

  return {
    verdict: videoSupported === true ? "supported" : "unknown",
    checkedBy: "probe",
    container,
    videoSupported,
    audioWarning,
    reason: null,
    codecBadges,
    codecSummary: buildCodecSummary(probe),
  };
}

function evaluateFromFilename(
  input: MediaCapabilityInput,
  env: MediaCapabilityEnvironment,
  container: string | null,
  codecBadges: string[],
): MediaCapabilityResult {
  if (container === "mkv" && (env.isSafari || env.isIOS)) {
    return {
      verdict: "unsupported",
      checkedBy: "filename",
      container,
      videoSupported: false,
      audioWarning: null,
      reason: "Safari / iOS 不支持 MKV 容器，请切换其他片源或使用外部播放器。",
      codecBadges,
      codecSummary: null,
    };
  }

  const text = `${input.fileName} ${input.qualityText ?? ""}`;
  if (/hi10p|hi10|10bit.*(avc|h\.?264)|(avc|h\.?264).*10bit|yuv420p10/i.test(text)) {
    return {
      verdict: "unsupported",
      checkedBy: "filename",
      container,
      videoSupported: false,
      audioWarning: null,
      reason: "文件名显示此视频可能是 H.264 10-bit（Hi10P）编码，主流浏览器无法解码，请切换其他片源或使用外部播放器。",
      codecBadges,
      codecSummary: null,
    };
  }

  return {
    verdict: "unknown",
    checkedBy: "filename",
    container,
    videoSupported: null,
    audioWarning: null,
    reason: null,
    codecBadges,
    codecSummary: null,
  };
}

function unsupported(
  reason: string,
  container: string | null,
  codecBadges: string[],
): MediaCapabilityResult {
  return {
    verdict: "unsupported",
    checkedBy: "probe",
    container,
    videoSupported: false,
    audioWarning: null,
    reason,
    codecBadges,
    codecSummary: null,
  };
}

function inferContainer(fileName: string, noBrowser?: boolean): string | null {
  const match = /\.([a-z0-9]{2,5})$/i.exec(fileName.trim());
  const extension = match?.[1]?.toLowerCase();
  if (!extension) return noBrowser ? "mkv" : null;
  if (extension === "mkv") return "mkv";
  if (extension === "webm") return "webm";
  if (extension === "mov") return "mov";
  if (["mp4", "m4v"].includes(extension)) return "mp4";
  return extension;
}

async function checkVideoSupport(
  video: VideoTrackInfo,
  container: string | null,
  env: MediaCapabilityEnvironment,
): Promise<boolean | null> {
  if (!video.codecString) return null;

  const contentType = videoContentType(video, container);
  if (!contentType) return null;

  const config: DecodingInfoConfig = {
    type: "file",
    video: {
      contentType,
      width: video.width ?? 1920,
      height: video.height ?? 1080,
      bitrate: 12_000_000,
      framerate: 30,
    },
  };

  const decoded = await tryDecodingInfo(env, config);
  if (decoded != null) return decoded;

  if (env.canPlayType) {
    try {
      return env.canPlayType(contentType) !== "";
    } catch {
      return null;
    }
  }
  return null;
}

async function checkAudioSupport(
  tracks: AudioTrackInfo[],
  env: MediaCapabilityEnvironment,
): Promise<string | null> {
  if (!tracks.length) return null;
  const track = tracks.find((item) => item.default) ?? tracks[0];
  const family = audioFamily(track);

  if (["AC3", "EAC3", "DTS", "TrueHD"].includes(family)) {
    return `画面可播放，但默认音轨（${family}）当前浏览器可能无法解码，可能会出现没有声音的情况。`;
  }

  // 主流浏览器对 AAC / FLAC / Opus / Vorbis / MP3 支持良好，避免误报
  if (["AAC", "FLAC", "Opus", "Vorbis", "MP3"].includes(family)) {
    return null;
  }

  const contentType = audioContentType(track);
  if (!contentType) return null;

  const decoded = await tryDecodingInfo(env, {
    type: "file",
    audio: {
      contentType,
      channels: track.channels ?? 2,
      sampleRate: 48_000,
      bitrate: 256_000,
    },
  });
  if (decoded === false) {
    return `画面可播放，但默认音轨（${family}）当前浏览器可能无法解码，可能会出现没有声音的情况。`;
  }
  return null;
}

async function tryDecodingInfo(
  env: MediaCapabilityEnvironment,
  config: DecodingInfoConfig,
): Promise<boolean | null> {
  if (!env.decodingInfo) return null;
  try {
    const result = await withTimeout(env.decodingInfo(config), 1500);
    return result.supported;
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function videoContentType(video: VideoTrackInfo, container: string | null): string | null {
  const codec = sanitizeCodec(video.codecString);
  if (!codec) return null;
  if (video.codec === "av1" || video.codec === "vp9" || video.codec === "vp8") {
    return `video/webm; codecs="${codec}"`;
  }
  if (video.codec === "avc" || video.codec === "hevc") {
    if (container === "webm") return `video/webm; codecs="${codec}"`;
    return `video/mp4; codecs="${codec}"`;
  }
  return null;
}

function audioContentType(track: AudioTrackInfo): string | null {
  const codec = sanitizeCodec(track.codecString);
  if (!codec) return null;
  if (codec.startsWith("mp4a")) return `audio/mp4; codecs="${codec}"`;
  if (codec === "opus" || codec === "vorbis") return `audio/webm; codecs="${codec}"`;
  if (codec === "flac") return `audio/mp4; codecs="flac"`;
  if (codec === "mp3" || codec === "mp4a.69" || codec === "mp4a.6b") return "audio/mpeg";
  return null;
}

function sanitizeCodec(codec: string): string {
  return codec.replace(/["\\\r\n]/g, "").trim();
}

function audioFamily(track: AudioTrackInfo): string {
  const codec = `${track.codec} ${track.codecString}`.toLowerCase();
  if (codec.includes("eac3") || codec.includes("ec-3")) return "EAC3";
  if (codec.includes("ac3") || codec.includes("ac-3")) return "AC3";
  if (codec.includes("dts")) return "DTS";
  if (codec.includes("truehd") || codec.includes("mlp")) return "TrueHD";
  if (codec.includes("aac") || codec.includes("mp4a")) return "AAC";
  if (codec.includes("flac")) return "FLAC";
  if (codec.includes("opus")) return "Opus";
  if (codec.includes("vorbis")) return "Vorbis";
  if (codec.includes("mp3")) return "MP3";
  return track.codec ? track.codec.toUpperCase() : "未知";
}

function videoLabel(video: VideoTrackInfo): string {
  switch (video.codec) {
    case "avc":
      return "H.264";
    case "hevc":
      return "HEVC";
    case "av1":
      return "AV1";
    case "vp9":
      return "VP9";
    case "vp8":
      return "VP8";
    default:
      return video.codec.toUpperCase() || "未知";
  }
}

export function buildProbeBadges(probe: FileProbeMeta | null | undefined): string[] {
  return buildCodecBadges(
    probe?.status === "ok" || probe?.status === "partial" ? probe : null,
  );
}

function buildCodecBadges(probe: FileProbeMeta | null): string[] {
  if (!probe?.video) return [];
  const badges: string[] = [];
  const label = videoLabel(probe.video);
  if (label && label !== "未知") badges.push(label);
  if (probe.video.bitDepth) badges.push(`${probe.video.bitDepth}bit`);
  const audio = probe.audio.find((item) => item.default) ?? probe.audio[0];
  if (audio) badges.push(audioFamily(audio));
  return badges;
}

export function buildCodecSummary(probe: FileProbeMeta | null | undefined): string | null {
  const normalized =
    probe?.status === "ok" || probe?.status === "partial" ? probe : null;
  if (!normalized?.video) return null;
  const video = videoLabel(normalized.video);
  const depth = normalized.video.bitDepth ? `${normalized.video.bitDepth}bit` : "";
  const audio = normalized.audio.find((item) => item.default) ?? normalized.audio[0];
  const parts = [`${video}${depth ? ` ${depth}` : ""}`.trim()];
  if (audio) parts.push(audioFamily(audio));
  return parts.filter(Boolean).join(" · ");
}
