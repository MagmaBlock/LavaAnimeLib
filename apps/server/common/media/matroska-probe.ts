import type {
  AudioTrackInfo,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";
import {
  parseAacObjectType,
  parseAv1Configuration,
  parseAvcConfiguration,
  parseHevcConfiguration,
  vp9CodecString,
} from "./codec-info.js";
import type { ProbeRangeSource } from "./range-source.js";
import { PROBE_HARD_CAP, ProbeFailure } from "./range-source.js";
import { readBytes } from "./read-utils.js";
import type { StructuralProbeResult } from "./structural-types.js";

const ID = {
  EBML: 0x1a45dfa3,
  DOC_TYPE: 0x4282,
  SEGMENT: 0x18538067,
  SEEK_HEAD: 0x114d9b74,
  SEEK: 0x4dbb,
  SEEK_ID: 0x53ab,
  SEEK_POSITION: 0x53ac,
  INFO: 0x1549a966,
  TIMESTAMP_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_TYPE: 0x83,
  FLAG_DEFAULT: 0x88,
  CODEC_ID: 0x86,
  CODEC_PRIVATE: 0x63a2,
  LANGUAGE: 0x22b59c,
  LANGUAGE_IETF: 0x22b59d,
  NAME: 0x536e,
  VIDEO: 0xe0,
  PIXEL_WIDTH: 0xb0,
  PIXEL_HEIGHT: 0xba,
  DISPLAY_WIDTH: 0x54b0,
  DISPLAY_HEIGHT: 0x54ba,
  COLOUR: 0x55b0,
  BITS_PER_CHANNEL: 0x55b2,
  AUDIO: 0xe1,
  SAMPLING_FREQUENCY: 0xb5,
  CHANNELS: 0x9f,
} as const;

export function hasMatroskaMagic(head: Uint8Array): boolean {
  return (
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3
  );
}

interface ElementHeader {
  id: number;
  size: number | null;
  dataStart: number;
  dataEnd: number;
}

interface InfoData {
  durationMs: number | null;
}

interface VideoInfo {
  width: number | null;
  height: number | null;
  bitsPerChannel: number | null;
}

interface AudioInfo {
  channels: number | null;
  sampleRate: number | null;
}

interface RawTrack {
  type: number;
  codecId: string;
  codecPrivate: Buffer | null;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  video: VideoInfo;
  audio: AudioInfo;
}

export async function probeMatroska(
  source: ProbeRangeSource,
): Promise<StructuralProbeResult> {
  const ebml = await findTopLevelElement(source, ID.EBML);
  if (!ebml) {
    throw new ProbeFailure("unsupported", "unknown_container", "无法识别的视频容器格式");
  }

  const container = await readDocType(source, ebml);
  const segment = await findSegment(source, ebml.dataEnd);
  if (!segment) {
    throw new ProbeFailure("unsupported", "no_segment", "未找到 Matroska Segment");
  }

  const limit = segment.dataEnd;
  const seekPositions = new Map<number, number>();
  let info: InfoData | null = null;
  let tracks: RawTrack[] | null = null;

  let position = segment.dataStart;
  let guard = 0;
  while (position < limit && (!info || !tracks) && guard++ < 1_000_000) {
    const header = await readElementHeader(source, position, limit);
    if (!header) break;

    if (header.id === ID.SEEK_HEAD) {
      const data = await readElementData(source, header);
      collectSeekPositions(data, seekPositions);
    } else if (header.id === ID.INFO && !info) {
      info = parseInfo(await readElementData(source, header));
    } else if (header.id === ID.TRACKS && !tracks) {
      tracks = parseTracks(await readElementData(source, header));
    }

    if (header.dataEnd <= position) break;
    position = header.dataEnd;
  }

  if (!info || !tracks) {
    for (const [id, relativePosition] of seekPositions) {
      const absolute = segment.dataStart + relativePosition;
      if (absolute < segment.dataStart || absolute >= limit) continue;
      if (id === ID.INFO && !info) {
        info = parseInfo(await readElementData(source, await requireElement(source, absolute, limit, ID.INFO)));
      } else if (id === ID.TRACKS && !tracks) {
        tracks = parseTracks(
          await readElementData(source, await requireElement(source, absolute, limit, ID.TRACKS)),
        );
      }
    }
  }

  if (!tracks) {
    throw new ProbeFailure("unsupported", "no_tracks", "未找到 Matroska 轨道信息");
  }

  const videoTrack = tracks.find((track) => track.type === 0x01);
  const video = videoTrack ? buildVideoTrack(videoTrack) : null;
  if (!video) {
    throw new ProbeFailure("unsupported", "no_video_track", "文件中没有视频轨道");
  }

  return {
    container,
    durationMs: info?.durationMs ?? null,
    video,
    audio: tracks.filter((track) => track.type === 0x02).map(buildAudioTrack),
    subtitles: tracks.filter((track) => track.type === 0x11).map(buildSubtitleTrack),
  };
}

async function findTopLevelElement(
  source: ProbeRangeSource,
  targetId: number,
): Promise<ElementHeader | null> {
  let position = 0;
  let guard = 0;
  while (position < source.size && guard++ < 64) {
    const header = await readElementHeader(source, position, source.size);
    if (!header) return null;
    if (header.id === targetId) return header;
    if (header.dataEnd <= position) return null;
    position = header.dataEnd;
  }
  return null;
}

async function findSegment(
  source: ProbeRangeSource,
  start: number,
): Promise<ElementHeader | null> {
  let position = start;
  let guard = 0;
  while (position < source.size && guard++ < 64) {
    const header = await readElementHeader(source, position, source.size);
    if (!header) return null;
    if (header.id === ID.SEGMENT) return header;
    if (header.dataEnd <= position) return null;
    position = header.dataEnd;
  }
  return null;
}

async function readDocType(source: ProbeRangeSource, ebml: ElementHeader): Promise<string> {
  if (ebml.size != null && ebml.size > 64 * 1024) return "mkv";
  const data = await readElementData(source, ebml);
  let docType = "matroska";
  walkBufferElements(data, (id, start, end) => {
    if (id === ID.DOC_TYPE) docType = readString(data, start, end);
  });
  return docType === "webm" ? "webm" : "mkv";
}

async function requireElement(
  source: ProbeRangeSource,
  position: number,
  limit: number,
  expectedId: number,
): Promise<ElementHeader> {
  const header = await readElementHeader(source, position, limit);
  if (!header || header.id !== expectedId) {
    throw new ProbeFailure("failed", "seek_target_mismatch", "SeekHead 指向的元素不匹配");
  }
  return header;
}

async function readElementHeader(
  source: ProbeRangeSource,
  position: number,
  limit: number,
): Promise<ElementHeader | null> {
  if (position >= limit) return null;
  const raw = await readBytes(source, position, Math.min(12, limit - position));
  if (raw.length < 2) return null;

  const id = readVint(raw, 0, true);
  if (!id || id.length > 4) return null;
  const size = readVint(raw, id.length, false);
  if (!size) return null;

  const dataStart = position + id.length + size.length;
  if (dataStart > limit) return null;
  const sizeValue = size.unknown ? null : size.value;
  const dataEnd = sizeValue == null ? limit : Math.min(limit, dataStart + sizeValue);
  if (dataEnd < dataStart) return null;

  return { id: id.value, size: sizeValue, dataStart, dataEnd };
}

async function readElementData(
  source: ProbeRangeSource,
  element: ElementHeader,
): Promise<Buffer> {
  const size = element.size ?? element.dataEnd - element.dataStart;
  if (size > PROBE_HARD_CAP) {
    throw new ProbeFailure("unsupported", "range_byte_limit", "探测所需数据超过 4MB 上限");
  }
  return readBytes(source, element.dataStart, size);
}

function collectSeekPositions(buffer: Buffer, positions: Map<number, number>): void {
  walkBufferElements(buffer, (id, start, end) => {
    if (id !== ID.SEEK) return;
    const entry = buffer.subarray(start, end);
    let seekId: number | null = null;
    let seekPosition: number | null = null;
    walkBufferElements(entry, (childId, childStart, childEnd) => {
      if (childId === ID.SEEK_ID) seekId = readUint(entry, childStart, childEnd);
      else if (childId === ID.SEEK_POSITION) {
        seekPosition = readUint(entry, childStart, childEnd);
      }
    });
    if (seekId != null && seekPosition != null) {
      positions.set(seekId, seekPosition);
    }
  });
}

function parseInfo(buffer: Buffer): InfoData {
  let timestampScale = 1_000_000;
  let durationTicks: number | null = null;

  walkBufferElements(buffer, (id, start, end) => {
    if (id === ID.TIMESTAMP_SCALE) timestampScale = readUint(buffer, start, end);
    else if (id === ID.DURATION) durationTicks = readFloat(buffer, start, end);
  });

  return {
    durationMs:
      durationTicks == null
        ? null
        : Math.round((durationTicks * timestampScale) / 1_000_000),
  };
}

function parseTracks(buffer: Buffer): RawTrack[] {
  const tracks: RawTrack[] = [];
  walkBufferElements(buffer, (id, start, end) => {
    if (id !== ID.TRACK_ENTRY) return;
    const track = parseTrackEntry(buffer.subarray(start, end));
    if (track) tracks.push(track);
  });
  return tracks;
}

function parseTrackEntry(buffer: Buffer): RawTrack | null {
  let type = 0;
  let codecId = "";
  let codecPrivate: Buffer | null = null;
  let language: string | null = null;
  let languageIetf: string | null = null;
  let title: string | null = null;
  let isDefault = true;
  const video: VideoInfo = { width: null, height: null, bitsPerChannel: null };
  const audio: AudioInfo = { channels: null, sampleRate: null };

  walkBufferElements(buffer, (id, start, end) => {
    switch (id) {
      case ID.TRACK_TYPE:
        type = readUint(buffer, start, end);
        break;
      case ID.CODEC_ID:
        codecId = readString(buffer, start, end);
        break;
      case ID.CODEC_PRIVATE:
        codecPrivate = buffer.subarray(start, end);
        break;
      case ID.LANGUAGE:
        language = readString(buffer, start, end);
        break;
      case ID.LANGUAGE_IETF:
        languageIetf = readString(buffer, start, end);
        break;
      case ID.NAME:
        title = readString(buffer, start, end) || null;
        break;
      case ID.FLAG_DEFAULT:
        isDefault = readUint(buffer, start, end) !== 0;
        break;
      case ID.VIDEO:
        parseVideoElement(buffer, start, end, video);
        break;
      case ID.AUDIO:
        parseAudioElement(buffer, start, end, audio);
        break;
      default:
        break;
    }
  });

  if (!codecId || (type !== 0x01 && type !== 0x02 && type !== 0x11)) return null;

  return {
    type,
    codecId,
    codecPrivate,
    language: normalizeLanguage(languageIetf ?? language),
    title,
    isDefault,
    video,
    audio,
  };
}

function parseVideoElement(
  buffer: Buffer,
  start: number,
  end: number,
  video: VideoInfo,
): void {
  walkBufferElements(buffer.subarray(start, end), (id, childStart, childEnd) => {
    const localStart = start + childStart;
    const localEnd = start + childEnd;
    if (id === ID.PIXEL_WIDTH) {
      video.width = readUint(buffer, localStart, localEnd);
    } else if (id === ID.PIXEL_HEIGHT) {
      video.height = readUint(buffer, localStart, localEnd);
    } else if (id === ID.DISPLAY_WIDTH && video.width == null) {
      video.width = readUint(buffer, localStart, localEnd);
    } else if (id === ID.DISPLAY_HEIGHT && video.height == null) {
      video.height = readUint(buffer, localStart, localEnd);
    } else if (id === ID.COLOUR) {
      const colour = buffer.subarray(localStart, localEnd);
      walkBufferElements(colour, (colourId, colourStart, colourEnd) => {
        if (colourId === ID.BITS_PER_CHANNEL) {
          video.bitsPerChannel = readUint(colour, colourStart, colourEnd);
        }
      });
    }
  });
}

function parseAudioElement(
  buffer: Buffer,
  start: number,
  end: number,
  audio: AudioInfo,
): void {
  walkBufferElements(buffer.subarray(start, end), (id, childStart, childEnd) => {
    const localStart = start + childStart;
    const localEnd = start + childEnd;
    if (id === ID.CHANNELS) audio.channels = readUint(buffer, localStart, localEnd);
    else if (id === ID.SAMPLING_FREQUENCY) {
      audio.sampleRate = Math.round(readFloat(buffer, localStart, localEnd) ?? 0) || null;
    }
  });
}

function buildVideoTrack(track: RawTrack): VideoTrackInfo {
  const codec = buildVideoCodec(track);
  return {
    codec: codec.codec,
    codecString: codec.codecString,
    profile: codec.profile,
    bitDepth: codec.bitDepth,
    width: track.video.width,
    height: track.video.height,
  };
}

function buildVideoCodec(track: RawTrack): {
  codec: string;
  codecString: string;
  profile: string | null;
  bitDepth: number | null;
} {
  const bits = track.video.bitsPerChannel;

  switch (track.codecId) {
    case "V_MPEG4/ISO/AVC":
      return parseAvcConfiguration(track.codecPrivate, "avc1");
    case "V_MPEGH/ISO/HEVC":
      return parseHevcConfiguration(track.codecPrivate, "hvc1");
    case "V_AV1": {
      const config = parseAv1Configuration(track.codecPrivate);
      return {
        codec: "av1",
        codecString: config?.codecString ?? "",
        profile: config ? (config.profile === 0 ? "Main" : `Profile ${config.profile}`) : null,
        bitDepth: config?.bitDepth ?? (bits && bits > 0 ? bits : null),
      };
    }
    case "V_VP9": {
      const bitDepth = bits && bits > 0 ? bits : 8;
      return {
        codec: "vp9",
        codecString: vp9CodecString(0, 10, bitDepth),
        profile: "Profile 0",
        bitDepth,
      };
    }
    case "V_VP8":
      return { codec: "vp8", codecString: "vp8", profile: null, bitDepth: 8 };
    case "V_PRORES":
      return { codec: "prores", codecString: "prores", profile: null, bitDepth: 10 };
    case "V_MPEG4/ISO/ASP":
      return { codec: "mpeg4", codecString: "mp4v", profile: null, bitDepth: 8 };
    case "V_MPEG2":
      return { codec: "mpeg2", codecString: "", profile: null, bitDepth: 8 };
    default:
      return {
        codec: track.codecId.toLowerCase(),
        codecString: "",
        profile: null,
        bitDepth: bits && bits > 0 ? bits : null,
      };
  }
}

function buildAudioTrack(track: RawTrack): AudioTrackInfo {
  const codecId = track.codecId;
  let codec = "";
  let codecString = "";

  if (codecId.startsWith("A_AAC")) {
    const objectType = parseAacObjectType(track.codecPrivate);
    codec = "aac";
    codecString = objectType ? `mp4a.40.${objectType}` : "mp4a";
  } else {
    switch (codecId) {
      case "A_OPUS":
        codec = "opus";
        codecString = "opus";
        break;
      case "A_FLAC":
        codec = "flac";
        codecString = "fLaC";
        break;
      case "A_AC3":
        codec = "ac3";
        codecString = "ac-3";
        break;
      case "A_EAC3":
        codec = "eac3";
        codecString = "ec-3";
        break;
      case "A_DTS":
        codec = "dts";
        codecString = "dts";
        break;
      case "A_TRUEHD":
        codec = "truehd";
        codecString = "mlpa";
        break;
      case "A_VORBIS":
        codec = "vorbis";
        codecString = "vorbis";
        break;
      case "A_MPEG/L3":
        codec = "mp3";
        codecString = "mp3";
        break;
      case "A_MPEG/L2":
        codec = "mp2";
        codecString = "mp2";
        break;
      default:
        if (codecId.startsWith("A_PCM/")) {
          codec = "pcm";
          codecString = "pcm";
        } else {
          codec = codecId.toLowerCase();
        }
        break;
    }
  }

  const channels = resolveOpusChannels(track) ?? track.audio.channels;

  return {
    codec,
    codecString,
    channels: channels && channels > 0 ? channels : null,
    language: track.language,
    default: track.isDefault,
  };
}

function resolveOpusChannels(track: RawTrack): number | null {
  if (track.codecId !== "A_OPUS" || !track.codecPrivate) return null;
  if (track.codecPrivate.length < 10) return null;
  if (track.codecPrivate.toString("latin1", 0, 8) !== "OpusHead") return null;
  const channels = track.codecPrivate[9];
  return channels > 0 ? channels : null;
}

function buildSubtitleTrack(track: RawTrack): SubtitleTrackInfo {
  return {
    codec: normalizeSubtitleCodec(track.codecId),
    codecString: track.codecId,
    language: track.language,
    default: track.isDefault,
    title: track.title,
  };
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

function normalizeLanguage(language: string | null): string | null {
  if (!language) return null;
  const value = language.trim();
  if (!value || value === "und" || value === "undetermined") return null;
  return value;
}

interface VintResult {
  value: number;
  length: number;
  unknown: boolean;
}

function readVint(buffer: Uint8Array, offset: number, keepMarker: boolean): VintResult | null {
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

  let unknown = false;
  if (!keepMarker) {
    unknown = (first & (mask - 1)) === mask - 1;
    for (let i = 1; i < length && unknown; i++) {
      if (buffer[offset + i] !== 0xff) unknown = false;
    }
  }

  return { value, length, unknown };
}

function walkBufferElements(
  buffer: Buffer,
  visitor: (id: number, start: number, end: number) => boolean | void,
): void {
  let position = 0;
  let guard = 0;
  while (position < buffer.length && guard++ < 1_000_000) {
    const id = readVint(buffer, position, true);
    if (!id || id.length > 4) return;
    const size = readVint(buffer, position + id.length, false);
    if (!size) return;

    const dataStart = position + id.length + size.length;
    if (dataStart > buffer.length) return;
    const dataEnd = size.unknown
      ? buffer.length
      : Math.min(buffer.length, dataStart + size.value);

    if (visitor(id.value, dataStart, dataEnd) === false) return;
    if (dataEnd <= position) return;
    position = dataEnd;
  }
}

function readUint(buffer: Buffer, start: number, end: number): number {
  let value = 0;
  for (let i = start; i < end; i++) value = value * 256 + buffer[i];
  return value;
}

function readFloat(buffer: Buffer, start: number, end: number): number | null {
  const length = end - start;
  if (length === 4) return buffer.readFloatBE(start);
  if (length === 8) return buffer.readDoubleBE(start);
  return null;
}

function readString(buffer: Buffer, start: number, end: number): string {
  return buffer.toString("utf8", start, end).replace(/\0+$/, "").trim();
}
