import { ALL_FORMATS, CustomSource, Input } from "mediabunny";
import type {
  AudioTrackInfo,
  FileProbeStatus,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";
import { ProbeFailure, ProbeRangeSource } from "./range-source.js";

export const PROBE_ENGINE = "mediabunny";
export const PROBE_ENGINE_VERSION = "1.66.7";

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
    let subtitles = await readSubtitleTracks(input);
    if (container === "mkv" || container === "webm") {
      const ebmlSubtitles = readMatroskaSubtitles(source);
      if (ebmlSubtitles.length > subtitles.length) subtitles = ebmlSubtitles;
    }

    const status: FileProbeStatus =
      !video.codecString || video.bitDepth == null || video.width == null || video.height == null
        ? "partial"
        : "ok";

    return {
      container,
      durationMs: duration == null ? null : Math.round(duration * 1000),
      video,
      audio,
      subtitles,
      status,
      error: null,
    };
  } catch (error) {
    if (error instanceof ProbeFailure) throw error;
    throw new ProbeFailure(
      "failed",
      "parse_error",
      error instanceof Error ? error.message : String(error),
    );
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
    const value = raw ?? buildHevcCodecString(description);
    if (value && (container === "mkv" || container === "webm") && /^hev1\./i.test(value)) {
      // Matroska 的 CodecPrivate 携带参数集（out-of-band），RFC 6381 对应 hvc1
      return `hvc1.${value.slice(5)}`;
    }
    if (value) return value;
  }

  if (codec === "avc") {
    if (raw) return raw;
    return buildAvcCodecString(description) ?? "avc";
  }

  if (raw) return raw;
  if (codec === "av1" || codec === "vp9" || codec === "vp8" || codec === "prores") return codec;
  return "";
}

function buildAvcCodecString(description: Uint8Array | null): string | null {
  if (!description || description.length < 4 || description[0] !== 1) return null;
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`;
}

function buildHevcCodecString(description: Uint8Array | null): string | null {
  if (!description || description.length < 13 || description[0] !== 1) return null;
  const profileIdc = description[1] & 0x1f;
  const levelIdc = description[12];
  return `hvc1.${profileIdc}.4.L${levelIdc}`;
}

function deriveBitDepth(
  codec: string,
  codecString: string,
  description: Uint8Array | null,
): number | null {
  if (codec === "avc") {
    return description ? parseAvcBitDepth(description) : null;
  }
  if (codec === "hevc") {
    if (description && description.length > 17) {
      return (description[17] & 0x07) + 8;
    }
    return null;
  }
  if (codec === "av1") {
    const parts = codecString.split(".");
    const depth = Number(parts[parts.length - 1]);
    return Number.isFinite(depth) && depth > 0 ? depth : null;
  }
  if (codec === "vp9") {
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
    const profileIdc = description && description.length > 1 ? description[1] : null;
    switch (profileIdc) {
      case 66:
        return "Baseline";
      case 77:
        return "Main";
      case 88:
        return "Extended";
      case 100:
        return "High";
      case 110:
        return "High 10";
      case 122:
        return "High 4:2:2";
      case 244:
        return "High 4:4:4";
      default:
        return bitDepth && bitDepth > 8 ? "High 10" : profileIdc == null ? null : `Profile ${profileIdc}`;
    }
  }
  if (codec === "hevc") {
    const profileIdc = description && description.length > 1 ? description[1] & 0x1f : null;
    if (profileIdc === 1) return "Main";
    if (profileIdc === 2) return "Main 10";
    if (profileIdc === 3) return "Main Still Picture";
    if (profileIdc === 4) return "RExt";
    return profileIdc == null ? null : `Profile ${profileIdc}`;
  }
  if (codec === "av1") return bitDepth && bitDepth > 8 ? "Main 10" : "Main";
  if (codec === "vp9") return null;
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

function parseAvcBitDepth(description: Uint8Array): number | null {
  const numSps = description[5] & 0x1f;
  let offset = 6;
  for (let i = 0; i < numSps; i++) {
    if (offset + 2 > description.length) return null;
    const length = (description[offset] << 8) | description[offset + 1];
    offset += 2;
    if (length <= 0 || offset + length > description.length) return null;
    const sps = description.subarray(offset, offset + length);
    offset += length;
    const depth = parseSpsBitDepth(removeEmulationPrevention(sps.subarray(1)));
    if (depth != null) return depth;
  }
  return null;
}

function parseSpsBitDepth(rbsp: Uint8Array): number | null {
  const reader = new BitReader(rbsp);
  const profileIdc = reader.readBits(8);
  reader.readBits(8);
  reader.readBits(8);
  reader.readUE();
  if (
    profileIdc === 100 ||
    profileIdc === 110 ||
    profileIdc === 122 ||
    profileIdc === 244 ||
    profileIdc === 44 ||
    profileIdc === 83 ||
    profileIdc === 86 ||
    profileIdc === 118 ||
    profileIdc === 128 ||
    profileIdc === 138 ||
    profileIdc === 139 ||
    profileIdc === 134 ||
    profileIdc === 135
  ) {
    const chromaFormatIdc = reader.readUE();
    if (chromaFormatIdc === 3) reader.readBits(1);
    const bitDepthLumaMinus8 = reader.readUE();
    reader.readUE();
    return bitDepthLumaMinus8 + 8;
  }
  return 8;
}

function removeEmulationPrevention(data: Uint8Array): Uint8Array {
  const output = new Uint8Array(data.length);
  let written = 0;
  let zeros = 0;
  for (const byte of data) {
    if (zeros >= 2 && byte === 0x03) {
      zeros = 0;
      continue;
    }
    output[written++] = byte;
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return output.subarray(0, written);
}

class BitReader {
  private readonly data: Uint8Array;
  private bitOffset = 0;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  readBits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.data[this.bitOffset >> 3];
      if (byte === undefined) throw new Error("SPS 数据不完整");
      const bit = (byte >> (7 - (this.bitOffset & 7))) & 1;
      value = (value << 1) | bit;
      this.bitOffset += 1;
    }
    return value;
  }

  readUE(): number {
    let leadingZeros = 0;
    while (this.readBits(1) === 0) {
      leadingZeros += 1;
      if (leadingZeros > 31) throw new Error("SPS 指数哥伦布编码无效");
    }
    if (leadingZeros === 0) return 0;
    return (1 << leadingZeros) - 1 + this.readBits(leadingZeros);
  }
}

const EBML_SEGMENT = 0x18538067;
const EBML_TRACKS = 0x1654ae6b;
const EBML_TRACK_ENTRY = 0xae;
const EBML_TRACK_TYPE = 0x83;
const EBML_CODEC_ID = 0x86;
const EBML_LANGUAGE = 0x22b59c;
const EBML_NAME = 0x536e;
const EBML_FLAG_DEFAULT = 0x88;

function readMatroskaSubtitles(source: ProbeRangeSource): SubtitleTrackInfo[] {
  const buffer = source.getHeadBytes();
  if (buffer.length === 0) return [];

  const segment = findElement(buffer, 0, buffer.length, EBML_SEGMENT);
  if (!segment) return [];
  const tracks = findElement(buffer, segment.dataStart, segment.dataEnd, EBML_TRACKS);
  if (!tracks) return [];

  const result: SubtitleTrackInfo[] = [];
  walkElements(buffer, tracks.dataStart, tracks.dataEnd, (id, dataStart, dataEnd) => {
    if (id !== EBML_TRACK_ENTRY) return;
    let trackType = 0;
    let codecId = "";
    let language = "und";
    let title: string | null = null;
    let isDefault = true;

    walkElements(buffer, dataStart, dataEnd, (childId, childStart, childEnd) => {
      if (childId === EBML_TRACK_TYPE) trackType = readUint(buffer, childStart, childEnd);
      else if (childId === EBML_CODEC_ID) codecId = readString(buffer, childStart, childEnd);
      else if (childId === EBML_LANGUAGE) language = readString(buffer, childStart, childEnd);
      else if (childId === EBML_NAME) title = readString(buffer, childStart, childEnd) || null;
      else if (childId === EBML_FLAG_DEFAULT) isDefault = readUint(buffer, childStart, childEnd) !== 0;
    });

    if (trackType !== 0x11 || !codecId) return;
    result.push({
      codec: normalizeSubtitleCodec(codecId),
      codecString: codecId,
      language: language && language !== "und" ? language : null,
      default: isDefault,
      title,
    });
  });

  return result;
}

function normalizeSubtitleCodec(codecId: string): string {
  const map: Record<string, string> = {
    "S_TEXT/UTF8": "srt",
    "S_TEXT/ASS": "ass",
    "S_TEXT/SSA": "ssa",
    "S_TEXT/WEBVTT": "vtt",
    "S_HDMV/PGS": "pgs",
    "S_VOBSUB": "vobsub",
    "S_DVBSUB": "dvbsub",
  };
  return map[codecId] ?? codecId.toLowerCase();
}

interface ElementRange {
  dataStart: number;
  dataEnd: number;
}

function findElement(
  buffer: Buffer,
  start: number,
  end: number,
  targetId: number,
): ElementRange | null {
  let result: ElementRange | null = null;
  walkElements(buffer, start, end, (id, dataStart, dataEnd) => {
    if (id === targetId) {
      result = { dataStart, dataEnd };
      return false;
    }
  });
  return result;
}

function walkElements(
  buffer: Buffer,
  start: number,
  end: number,
  visitor: (id: number, dataStart: number, dataEnd: number) => boolean | void,
): void {
  let position = start;
  while (position < end) {
    const id = readVint(buffer, position, true);
    if (!id || id.length > 4) return;
    const size = readVint(buffer, position + id.length, false);
    if (!size) return;

    const dataStart = position + id.length + size.length;
    if (dataStart > end) return;
    const isUnknownSize = size.value === (2 ** (7 * size.length) - 1);
    const dataEnd = isUnknownSize ? end : Math.min(end, dataStart + size.value);

    if (visitor(id.value, dataStart, dataEnd) === false) return;
    if (dataEnd <= position) return;
    position = dataEnd;
  }
}

function readVint(
  buffer: Buffer,
  offset: number,
  keepMarker: boolean,
): { value: number; length: number } | null {
  const first = buffer[offset];
  if (first === undefined || first === 0) return null;

  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > buffer.length) return null;

  let value = keepMarker ? first : first & (mask - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + buffer[offset + i];
  }
  return { value, length };
}

function readUint(buffer: Buffer, start: number, end: number): number {
  let value = 0;
  for (let i = start; i < end; i++) value = value * 256 + buffer[i];
  return value;
}

function readString(buffer: Buffer, start: number, end: number): string {
  return buffer.toString("utf8", start, end).replace(/\0+$/, "").trim();
}
