import type {
  AudioTrackInfo,
  SubtitleTrackInfo,
  VideoTrackInfo,
} from "@lavaanime/shared";
import {
  parseAv1Configuration,
  parseAvcConfiguration,
  parseEsds,
  parseHevcConfiguration,
  parseVpcC,
  vp9CodecString,
} from "./codec-info.js";
import type { ProbeRangeSource } from "./range-source.js";
import { ProbeFailure } from "./range-source.js";
import { readBytes } from "./read-utils.js";
import type { StructuralProbeResult } from "./structural-types.js";

const MAX_BOX_DATA = 4 * 1024 * 1024;
const TOP_LEVEL_TYPES = new Set([
  "ftyp",
  "styp",
  "moov",
  "mdat",
  "free",
  "skip",
  "wide",
  "pdin",
  "sidx",
  "moof",
  "uuid",
  "meta",
  "junk",
]);

interface BoxHeader {
  type: string;
  size: number;
  dataStart: number;
  dataEnd: number;
}

interface LocalBox {
  type: string;
  dataStart: number;
  dataEnd: number;
}

interface MdiaInfo {
  handler: string | null;
  language: string | null;
  stsd: BoxHeader | null;
}

type ParsedTrack =
  | { kind: "video"; value: VideoTrackInfo }
  | { kind: "audio"; value: AudioTrackInfo }
  | { kind: "subtitle"; value: SubtitleTrackInfo };

export function hasIsoBmffMagic(head: Uint8Array): boolean {
  if (head.length < 8) return false;
  const type = Buffer.from(head.subarray(4, 8)).toString("latin1");
  return TOP_LEVEL_TYPES.has(type);
}

export async function probeIsoBmff(
  source: ProbeRangeSource,
): Promise<StructuralProbeResult> {
  let position = 0;
  let moov: BoxHeader | null = null;
  let brand = "";
  let guard = 0;

  while (position < source.size && guard++ < 100_000) {
    const box = await readBoxHeader(source, position, source.size);
    if (!box) break;
    if (box.type === "ftyp") {
      const data = await readBytes(
        source,
        box.dataStart,
        Math.min(4, box.dataEnd - box.dataStart),
      );
      if (data.length >= 4) brand = data.toString("latin1", 0, 4);
    } else if (box.type === "moov") {
      moov = box;
      break;
    }
    if (box.dataEnd <= position) break;
    position = box.dataEnd;
  }

  if (!moov) {
    throw new ProbeFailure("unsupported", "moov_not_found", "未找到 MP4 moov 元数据");
  }

  let durationMs: number | null = null;
  const parsed: ParsedTrack[] = [];

  let childPosition = moov.dataStart;
  guard = 0;
  while (childPosition < moov.dataEnd && guard++ < 100_000) {
    const box = await readBoxHeader(source, childPosition, moov.dataEnd);
    if (!box) break;
    if (box.type === "mvhd") {
      durationMs = parseMvhd(await readPayload(source, box));
    } else if (box.type === "trak") {
      const track = await parseTrak(source, box);
      if (track) parsed.push(track);
    }
    if (box.dataEnd <= childPosition) break;
    childPosition = box.dataEnd;
  }

  const video = parsed.find((track) => track.kind === "video");
  if (!video || video.kind !== "video") {
    throw new ProbeFailure("unsupported", "no_video_track", "文件中没有视频轨道");
  }

  const audio = parsed
    .filter((track): track is Extract<ParsedTrack, { kind: "audio" }> => track.kind === "audio")
    .map((track, index) => ({ ...track.value, default: index === 0 }));
  const subtitles = parsed
    .filter(
      (track): track is Extract<ParsedTrack, { kind: "subtitle" }> => track.kind === "subtitle",
    )
    .map((track, index) => ({ ...track.value, default: index === 0 }));

  return {
    container: brand.toLowerCase() === "qt" ? "mov" : "mp4",
    durationMs,
    video: video.value,
    audio,
    subtitles,
  };
}

async function readBoxHeader(
  source: ProbeRangeSource,
  position: number,
  limit: number,
): Promise<BoxHeader | null> {
  if (position + 8 > limit) return null;
  const raw = await readBytes(source, position, Math.min(16, limit - position));
  if (raw.length < 8) return null;

  let size = raw.readUInt32BE(0);
  let headerSize = 8;
  if (size === 1) {
    if (raw.length < 16) return null;
    size = Number(raw.readBigUInt64BE(8));
    headerSize = 16;
  } else if (size === 0) {
    size = limit - position;
  }

  if (size < headerSize) return null;
  const dataStart = position + headerSize;
  const dataEnd = Math.min(limit, position + size);
  if (dataEnd < dataStart) return null;

  return { type: raw.toString("latin1", 4, 8), size, dataStart, dataEnd };
}

async function readPayload(
  source: ProbeRangeSource,
  box: BoxHeader,
  maxBytes = MAX_BOX_DATA,
): Promise<Buffer> {
  const size = box.dataEnd - box.dataStart;
  if (size > maxBytes) {
    throw new ProbeFailure("failed", "box_too_large", `元数据盒过大（${size} 字节）`);
  }
  return readBytes(source, box.dataStart, size);
}

async function parseTrak(
  source: ProbeRangeSource,
  trak: BoxHeader,
): Promise<ParsedTrack | null> {
  let width: number | null = null;
  let height: number | null = null;
  let mdia: MdiaInfo | null = null;

  let position = trak.dataStart;
  let guard = 0;
  while (position < trak.dataEnd && guard++ < 1024) {
    const box = await readBoxHeader(source, position, trak.dataEnd);
    if (!box) break;
    if (box.type === "tkhd") {
      const dims = parseTkhd(await readPayload(source, box));
      width = dims.width;
      height = dims.height;
    } else if (box.type === "mdia") {
      mdia = await parseMdia(source, box);
    }
    if (box.dataEnd <= position) break;
    position = box.dataEnd;
  }

  if (!mdia?.stsd || !mdia.handler) return null;

  const stsdBuffer = await readPayload(source, mdia.stsd);
  return parseStsdEntry(stsdBuffer, mdia.handler, width, height, mdia.language);
}

async function parseMdia(
  source: ProbeRangeSource,
  mdia: BoxHeader,
): Promise<MdiaInfo> {
  let handler: string | null = null;
  let language: string | null = null;
  let stsd: BoxHeader | null = null;

  let position = mdia.dataStart;
  let guard = 0;
  while (position < mdia.dataEnd && guard++ < 1024) {
    const box = await readBoxHeader(source, position, mdia.dataEnd);
    if (!box) break;
    if (box.type === "mdhd") {
      language = parseMdhdLanguage(await readPayload(source, box));
    } else if (box.type === "hdlr") {
      handler = parseHdlr(await readPayload(source, box));
    } else if (box.type === "minf") {
      const stbl = await findChildBox(source, box, "stbl");
      if (stbl) stsd = await findChildBox(source, stbl, "stsd");
    }
    if (box.dataEnd <= position) break;
    position = box.dataEnd;
  }

  return { handler, language, stsd };
}

async function findChildBox(
  source: ProbeRangeSource,
  parent: BoxHeader,
  type: string,
): Promise<BoxHeader | null> {
  let position = parent.dataStart;
  let guard = 0;
  while (position < parent.dataEnd && guard++ < 100_000) {
    const box = await readBoxHeader(source, position, parent.dataEnd);
    if (!box) return null;
    if (box.type === type) return box;
    if (box.dataEnd <= position) return null;
    position = box.dataEnd;
  }
  return null;
}

function parseMvhd(buffer: Buffer): number | null {
  if (buffer.length < 20) return null;
  const version = buffer[0];
  if (version === 1 && buffer.length < 32) return null;
  const timescale = version === 1 ? buffer.readUInt32BE(20) : buffer.readUInt32BE(12);
  const duration =
    version === 1
      ? Number(buffer.readBigUInt64BE(24))
      : buffer.readUInt32BE(16);
  if (!timescale || !Number.isFinite(duration)) return null;
  return Math.round((duration / timescale) * 1000);
}

function parseTkhd(buffer: Buffer): { width: number | null; height: number | null } {
  if (buffer.length < 8) return { width: null, height: null };
  const version = buffer[0];
  const offset = version === 1 ? 88 : 76;
  if (buffer.length < offset + 8) return { width: null, height: null };
  const width = buffer.readUInt32BE(offset) / 65536;
  const height = buffer.readUInt32BE(offset + 4) / 65536;
  return {
    width: width > 0 ? Math.round(width) : null,
    height: height > 0 ? Math.round(height) : null,
  };
}

function parseMdhdLanguage(buffer: Buffer): string | null {
  if (buffer.length < 22) return null;
  const version = buffer[0];
  const offset = version === 1 ? 32 : 20;
  if (buffer.length < offset + 2) return null;
  const packed = buffer.readUInt16BE(offset);
  if (packed === 0) return null;
  const language = String.fromCharCode(
    ((packed >> 10) & 0x1f) + 0x60,
    ((packed >> 5) & 0x1f) + 0x60,
    (packed & 0x1f) + 0x60,
  );
  return language === "und" ? null : language;
}

function parseHdlr(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  const handler = buffer.toString("latin1", 8, 12).trim();
  return handler || null;
}

function parseStsdEntry(
  buffer: Buffer,
  handler: string,
  tkhdWidth: number | null,
  tkhdHeight: number | null,
  language: string | null,
): ParsedTrack | null {
  if (buffer.length < 8) return null;
  const entryCount = Math.min(buffer.readUInt32BE(4), 64);
  let position = 8;

  for (let i = 0; i < entryCount && position < buffer.length; i++) {
    const entry = readLocalBox(buffer, position, buffer.length);
    if (!entry) return null;
    if (handler === "vide") {
      const track = parseVisualEntry(buffer, entry, tkhdWidth, tkhdHeight);
      if (track) return track;
    } else if (handler === "soun") {
      const track = parseAudioEntry(buffer, entry, language);
      if (track) return track;
    } else if (isSubtitleHandler(handler) || isSubtitleEntry(entry.type)) {
      return {
        kind: "subtitle",
        value: {
          codec: subtitleCodec(entry.type),
          codecString: entry.type,
          language,
          default: false,
          title: null,
        },
      };
    }
    position = entry.dataEnd;
  }

  return null;
}

function parseVisualEntry(
  buffer: Buffer,
  entry: LocalBox,
  tkhdWidth: number | null,
  tkhdHeight: number | null,
): ParsedTrack | null {
  const dataStart = entry.dataStart;
  if (entry.dataEnd - dataStart < 78) return null;

  const entryWidth = buffer.readUInt16BE(dataStart + 24);
  const entryHeight = buffer.readUInt16BE(dataStart + 26);
  const childrenStart = dataStart + 78;

  const avcC = findLocalBox(buffer, childrenStart, entry.dataEnd, ["avcC"]);
  const hvcC = findLocalBox(buffer, childrenStart, entry.dataEnd, ["hvcC"]);
  const av1C = findLocalBox(buffer, childrenStart, entry.dataEnd, ["av1C"]);
  const vpcC = findLocalBox(buffer, childrenStart, entry.dataEnd, ["vpcC"]);

  let codec = entry.type;
  let codecString = "";
  let profile: string | null = null;
  let bitDepth: number | null = null;

  switch (entry.type) {
    case "avc1":
    case "avc3": {
      const details = parseAvcConfiguration(
        childPayload(buffer, avcC),
        entry.type,
      );
      codec = details.codec;
      codecString = details.codecString;
      profile = details.profile;
      bitDepth = details.bitDepth;
      break;
    }
    case "hvc1":
    case "hev1":
    case "dvh1":
    case "dvhe": {
      const details = parseHevcConfiguration(
        childPayload(buffer, hvcC),
        entry.type === "hev1" ? "hev1" : "hvc1",
      );
      codec = details.codec;
      codecString = details.codecString;
      profile = details.profile;
      bitDepth = details.bitDepth;
      break;
    }
    case "av01": {
      const config = parseAv1Configuration(childPayload(buffer, av1C));
      codec = "av1";
      codecString = config?.codecString ?? "";
      profile = config
        ? config.profile === 0
          ? "Main"
          : `Profile ${config.profile}`
        : null;
      bitDepth = config?.bitDepth ?? null;
      break;
    }
    case "vp09": {
      const config = parseVpcC(childPayload(buffer, vpcC));
      codec = "vp9";
      bitDepth = config?.bitDepth ?? 8;
      codecString = vp9CodecString(config?.profile ?? 0, config?.level ?? 10, bitDepth);
      profile = config ? `Profile ${config.profile}` : null;
      break;
    }
    case "vp08":
      codec = "vp8";
      codecString = "vp8";
      bitDepth = 8;
      break;
    case "mp4v":
      codec = "mpeg4";
      codecString = "mp4v";
      bitDepth = 8;
      break;
    case "apch":
    case "apcn":
    case "ap4h":
    case "ap4x":
      codec = "prores";
      codecString = "prores";
      bitDepth = 10;
      break;
    default:
      codecString = "";
      break;
  }

  return {
    kind: "video",
    value: {
      codec,
      codecString,
      profile,
      bitDepth,
      width: tkhdWidth ?? (entryWidth > 0 ? entryWidth : null),
      height: tkhdHeight ?? (entryHeight > 0 ? entryHeight : null),
    },
  };
}

function parseAudioEntry(
  buffer: Buffer,
  entry: LocalBox,
  language: string | null,
): ParsedTrack | null {
  const dataStart = entry.dataStart;
  if (entry.dataEnd - dataStart < 28) return null;

  const version = buffer.readUInt16BE(dataStart + 8);
  const channels = buffer.readUInt16BE(dataStart + 16);
  const sampleRate = buffer.readUInt32BE(dataStart + 24) / 65536;
  let childrenStart = dataStart + 28;
  if (version === 1) childrenStart += 16;
  else if (version === 2) childrenStart += 36;

  const esds = findLocalBox(buffer, childrenStart, entry.dataEnd, ["esds"]);
  const dOps = findLocalBox(buffer, childrenStart, entry.dataEnd, ["dOps"]);

  let codec = entry.type;
  let codecString = "";
  let resolvedChannels: number | null = channels > 0 ? channels : null;
  let resolvedSampleRate: number | null = sampleRate > 0 ? sampleRate : null;

  switch (entry.type) {
    case "mp4a": {
      const config = parseEsds(childPayload(buffer, esds));
      if (config.objectTypeIndication === 0x6b || config.objectTypeIndication === 0x69) {
        codec = "mp3";
        codecString = "mp3";
      } else {
        codec = "aac";
        codecString = config.audioObjectType
          ? `mp4a.40.${config.audioObjectType}`
          : "mp4a";
      }
      break;
    }
    case "ac-3":
      codec = "ac3";
      codecString = "ac-3";
      break;
    case "ec-3":
      codec = "eac3";
      codecString = "ec-3";
      break;
    case "fLaC":
    case "FLAC":
      codec = "flac";
      codecString = "fLaC";
      break;
    case "Opus": {
      codec = "opus";
      codecString = "opus";
      const opus = parseDOps(childPayload(buffer, dOps));
      if (opus.channels) resolvedChannels = opus.channels;
      if (opus.sampleRate) resolvedSampleRate = opus.sampleRate;
      break;
    }
    case "dtsc":
    case "dtsh":
    case "dtsl":
    case "dtse":
      codec = "dts";
      codecString = "dts";
      break;
    case "mlpa":
      codec = "truehd";
      codecString = "mlpa";
      break;
    case "alac":
      codec = "alac";
      codecString = "alac";
      break;
    case "ipcm":
    case "sowt":
    case "twos":
    case "lpcm":
      codec = "pcm";
      codecString = "pcm";
      break;
    default:
      codecString = "";
      break;
  }

  return {
    kind: "audio",
    value: {
      codec,
      codecString,
      channels: resolvedChannels,
      language,
      default: false,
    },
  };
}

function parseDOps(
  data: Buffer | null,
): { channels: number | null; sampleRate: number | null } {
  if (!data || data.length < 8) return { channels: null, sampleRate: null };
  const channels = data[1];
  const sampleRate = data.readUInt32BE(4);
  return {
    channels: channels > 0 ? channels : null,
    sampleRate: sampleRate > 0 ? sampleRate : null,
  };
}

function readLocalBox(buffer: Buffer, position: number, limit: number): LocalBox | null {
  if (position + 8 > limit) return null;
  let size = buffer.readUInt32BE(position);
  let headerSize = 8;
  if (size === 1) {
    if (position + 16 > limit) return null;
    size = Number(buffer.readBigUInt64BE(position + 8));
    headerSize = 16;
  } else if (size === 0) {
    size = limit - position;
  }
  if (size < headerSize) return null;
  const dataStart = position + headerSize;
  const dataEnd = Math.min(limit, position + size);
  if (dataEnd < dataStart) return null;
  return {
    type: buffer.toString("latin1", position + 4, position + 8),
    dataStart,
    dataEnd,
  };
}

function findLocalBox(
  buffer: Buffer,
  start: number,
  end: number,
  types: string[],
): LocalBox | null {
  const wanted = new Set(types);
  let position = start;
  let guard = 0;
  while (position < end && guard++ < 4096) {
    const box = readLocalBox(buffer, position, end);
    if (!box) return null;
    if (wanted.has(box.type)) return box;
    if (box.dataEnd <= position) return null;
    position = box.dataEnd;
  }
  return null;
}

function childPayload(buffer: Buffer, box: LocalBox | null): Buffer | null {
  if (!box) return null;
  return buffer.subarray(box.dataStart, box.dataEnd);
}

function isSubtitleHandler(handler: string): boolean {
  return handler === "sbtl" || handler === "subt" || handler === "text" || handler === "clcp";
}

function isSubtitleEntry(type: string): boolean {
  return ["tx3g", "wvtt", "stpp", "c608", "c708", "text"].includes(type);
}

function subtitleCodec(type: string): string {
  switch (type) {
    case "tx3g":
      return "tx3g";
    case "wvtt":
      return "vtt";
    case "stpp":
      return "ttml";
    default:
      return type.toLowerCase();
  }
}
