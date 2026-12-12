import { ALL_FORMATS, CustomSource, Input } from "mediabunny";
import type {
  AudioTrackInfo,
  FileProbeStatus,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";
import {
  avcProfileName,
  hevcProfileName,
  parseAv1Configuration,
  parseAvcConfiguration,
  parseHevcConfiguration,
  parseVpcC,
  vp9CodecString,
} from "./codec-info.js";
import { hasIsoBmffMagic, probeIsoBmff } from "./isobmff-probe.js";
import { hasMatroskaMagic, probeMatroska } from "./matroska-probe.js";
import { ProbeFailure, ProbeRangeSource } from "./range-source.js";
import type { StructuralProbeResult } from "./structural-types.js";

export const PROBE_ENGINE = "structural";
export const PROBE_ENGINE_VERSION = "2.0.0";

export interface MediaProbeResult {
  container: string | null;
  durationMs: number | null;
  video: VideoTrackInfo | null;
  audio: AudioTrackInfo[];
  subtitles: SubtitleTrackInfo[];
  status: FileProbeStatus;
  error: string | null;
}

export async function probeMediaMetadata(source: ProbeRangeSource): Promise<MediaProbeResult> {
  try {
    const head = source.getHeadBytes();
    if (hasMatroskaMagic(head)) {
      return finalizeStructural(await probeMatroska(source));
    }
    if (hasIsoBmffMagic(head)) {
      return finalizeStructural(await probeIsoBmff(source));
    }
    return await probeWithMediabunny(source);
  } catch (error) {
    if (error instanceof ProbeFailure) throw error;
    throw new ProbeFailure(
      "failed",
      "parse_error",
      error instanceof Error ? error.message : String(error),
    );
  }
}

function finalizeStructural(result: StructuralProbeResult): MediaProbeResult {
  return {
    container: result.container,
    durationMs: result.durationMs,
    video: result.video,
    audio: result.audio,
    subtitles: result.subtitles,
    status: computeStatus(result.video),
    error: null,
  };
}

function computeStatus(video: VideoTrackInfo | null): FileProbeStatus {
  if (!video) return "partial";
  return !video.codecString ||
    video.bitDepth == null ||
    video.width == null ||
    video.height == null
    ? "partial"
    : "ok";
}

async function probeWithMediabunny(source: ProbeRangeSource): Promise<MediaProbeResult> {
  const customSource = new CustomSource({
    getSize: () => source.size,
    read: (start, end) => source.read(start, end),
    prefetchProfile: "none",
    maxCacheSize: 4 * 1024 * 1024,
  });
  const input = new Input({ source: customSource, formats: ALL_FORMATS });

  try {
    if (!(await input.canRead())) {
      throw new ProbeFailure("unsupported", "unknown_container", "无法识别的视频容器格式");
    }

    const format = await input.getFormat();
    const container = normalizeContainer(format.name);
    const duration = await input.getDurationFromMetadata().catch(() => null);

    const video = await readVideoTrack(input, container);
    if (!video) {
      throw new ProbeFailure("unsupported", "no_video_track", "文件中没有视频轨道");
    }

    const audio = await readAudioTracks(input);
    const subtitles = await readSubtitleTracks(input);

    return {
      container,
      durationMs: duration == null ? null : Math.round(duration * 1000),
      video,
      audio,
      subtitles,
      status: computeStatus(video),
      error: null,
    };
  } finally {
    input.dispose();
  }
}

async function readVideoTrack(input: Input, container: string): Promise<VideoTrackInfo | null> {
  const track = await input.getPrimaryVideoTrack();
  if (!track) return null;

  const codec = (await track.getCodec()) ?? "";
  const decoderConfig = await track.getDecoderConfig().catch(() => null);
  const description = toUint8Array(decoderConfig?.description);
  const rawCodecString = await track.getCodecParameterString().catch(() => null);
  const codecString = normalizeVideoCodecString(container, codec, rawCodecString, description);
  const bitDepth = deriveBitDepth(codec, codecString, description);

  return {
    codec,
    codecString,
    profile: deriveVideoProfile(codec, description, bitDepth),
    bitDepth,
    width: await track.getCodedWidth().catch(() => null),
    height: await track.getCodedHeight().catch(() => null),
  };
}

async function readAudioTracks(input: Input): Promise<AudioTrackInfo[]> {
  const tracks = await input.getAudioTracks();
  const result: AudioTrackInfo[] = [];

  for (const track of tracks) {
    const [codec, codecString, channels, language, disposition] = await Promise.all([
      track.getCodec().catch(() => null),
      track.getCodecParameterString().catch(() => null),
      track.getNumberOfChannels().catch(() => null),
      track.getLanguageCode().catch(() => "und"),
      track.getDisposition().catch(() => null),
    ]);
    if (!codec && !codecString) continue;

    result.push({
      codec: codec ?? "",
      codecString: codecString ?? codec ?? "",
      channels,
      language: language && language !== "und" ? language : null,
      default: disposition?.default ?? false,
    });
  }

  return result;
}

async function readSubtitleTracks(input: Input): Promise<SubtitleTrackInfo[]> {
  const tracks = await input.getTracks();
  const result: SubtitleTrackInfo[] = [];

  for (const track of tracks) {
    if (track.type !== "subtitle") continue;
    const [codec, codecString, language, disposition] = await Promise.all([
      track.getCodec().catch(() => null),
      track.getCodecParameterString().catch(() => null),
      track.getLanguageCode().catch(() => "und"),
      track.getDisposition().catch(() => null),
    ]);
    result.push({
      codec: codec ?? "",
      codecString,
      language: language && language !== "und" ? language : null,
      default: disposition?.default ?? false,
      title: null,
    });
  }

  return result;
}

function normalizeContainer(name: string): string {
  switch (name) {
    case "MP4":
      return "mp4";
    case "QuickTime File Format":
      return "mov";
    case "Matroska":
      return "mkv";
    case "WebM":
      return "webm";
    default:
      return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }
}

function normalizeVideoCodecString(
  container: string,
  codec: string,
  raw: string | null,
  description: Uint8Array | null,
): string {
  if (codec === "hevc") {
    const value = raw ?? (description ? parseHevcConfiguration(description).codecString : null);
    if (value && (container === "mkv" || container === "webm") && /^hev1\./i.test(value)) {
      // Matroska 的 CodecPrivate 携带参数集（out-of-band），RFC 6381 对应 hvc1
      return `hvc1.${value.slice(5)}`;
    }
    if (value) return value;
  }

  if (codec === "avc") {
    if (raw) return raw;
    return (description ? parseAvcConfiguration(description).codecString : "") || "avc";
  }

  if (codec === "av1") {
    if (raw) return raw;
    return parseAv1Configuration(description)?.codecString ?? "av1";
  }

  if (codec === "vp9") {
    if (raw) return raw;
    const config = parseVpcC(description);
    return config ? vp9CodecString(config.profile, config.level, config.bitDepth) : "vp09";
  }

  if (raw) return raw;
  if (codec === "vp8" || codec === "prores") return codec;
  return "";
}

function deriveBitDepth(
  codec: string,
  codecString: string,
  description: Uint8Array | null,
): number | null {
  if (codec === "avc") {
    return description ? parseAvcConfiguration(description).bitDepth : null;
  }
  if (codec === "hevc") {
    return description ? parseHevcConfiguration(description).bitDepth : null;
  }
  if (codec === "av1") {
    const config = parseAv1Configuration(description);
    if (config) return config.bitDepth;
    const parts = codecString.split(".");
    const depth = Number(parts[parts.length - 1]);
    return Number.isFinite(depth) && depth > 0 ? depth : null;
  }
  if (codec === "vp9") {
    const config = parseVpcC(description);
    if (config) return config.bitDepth;
    const depth = Number(codecString.split(".")[3]);
    return Number.isFinite(depth) && depth > 0 ? depth : null;
  }
  if (codec === "prores") return 10;
  return null;
}

function deriveVideoProfile(
  codec: string,
  description: Uint8Array | null,
  bitDepth: number | null,
): string | null {
  if (codec === "avc") {
    const profile = description ? avcProfileName(description[1]) : null;
    if (profile) return profile;
    return bitDepth && bitDepth > 8 ? "High 10" : null;
  }
  if (codec === "hevc") {
    return description ? hevcProfileName(description[1] & 0x1f) : null;
  }
  if (codec === "av1") {
    const config = parseAv1Configuration(description);
    if (config) return config.profile === 0 ? "Main" : `Profile ${config.profile}`;
    return bitDepth && bitDepth > 8 ? "Main 10" : "Main";
  }
  return null;
}

function toUint8Array(value: unknown): Uint8Array | null {
  if (!value) return null;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}
