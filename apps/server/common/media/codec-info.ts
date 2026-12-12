export interface VideoCodecDetails {
  codec: string;
  codecString: string;
  profile: string | null;
  bitDepth: number | null;
}

export interface Av1Config {
  profile: number;
  level: number;
  tier: number;
  bitDepth: number;
  codecString: string;
}

const HIGH_BIT_DEPTH_AVC_PROFILES = new Set([
  100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135,
]);

export function avcProfileName(profileIdc: number | null | undefined): string | null {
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
      return profileIdc == null ? null : `Profile ${profileIdc}`;
  }
}

export function hevcProfileName(profileIdc: number | null | undefined): string | null {
  switch (profileIdc) {
    case 1:
      return "Main";
    case 2:
      return "Main 10";
    case 3:
      return "Main Still Picture";
    case 4:
      return "RExt";
    default:
      return profileIdc == null ? null : `Profile ${profileIdc}`;
  }
}

export function parseAvcConfiguration(
  avcC: Uint8Array | null,
  prefix = "avc1",
): VideoCodecDetails {
  if (!avcC || avcC.length < 4 || avcC[0] !== 1) {
    return { codec: "avc", codecString: "", profile: null, bitDepth: null };
  }
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return {
    codec: "avc",
    codecString: `${prefix}.${hex(avcC[1])}${hex(avcC[2])}${hex(avcC[3])}`,
    profile: avcProfileName(avcC[1]),
    bitDepth: parseAvcBitDepth(avcC),
  };
}

export function parseHevcConfiguration(
  hvcC: Uint8Array | null,
  prefix = "hvc1",
): VideoCodecDetails {
  if (!hvcC || hvcC.length < 13 || hvcC[0] !== 1) {
    return { codec: "hevc", codecString: "", profile: null, bitDepth: null };
  }

  const space = (hvcC[1] >> 6) & 0x03;
  const tierFlag = (hvcC[1] >> 5) & 0x01;
  const profileIdc = hvcC[1] & 0x1f;
  const spacePrefix = space === 1 ? "A" : space === 2 ? "B" : space === 3 ? "C" : "";
  const compatibility = reverseBits32(
    ((hvcC[2] << 24) | (hvcC[3] << 16) | (hvcC[4] << 8) | hvcC[5]) >>> 0,
  );
  const levelIdc = hvcC[12];
  const constraints: string[] = [];
  for (let i = 6; i < 12 && i < hvcC.length; i++) {
    constraints.push(hvcC[i].toString(16).padStart(2, "0").toUpperCase());
  }
  while (constraints.length > 0 && constraints[constraints.length - 1] === "00") {
    constraints.pop();
  }

  const parts = [
    `${prefix}.${spacePrefix}${profileIdc}`,
    compatibility.toString(16).toUpperCase(),
    `${tierFlag === 1 ? "H" : "L"}${levelIdc}`,
    ...constraints,
  ];

  return {
    codec: "hevc",
    codecString: parts.join("."),
    profile: hevcProfileName(profileIdc),
    bitDepth: hvcC.length > 17 ? (hvcC[17] & 0x07) + 8 : null,
  };
}

export function parseAv1Configuration(av1C: Uint8Array | null): Av1Config | null {
  if (!av1C || av1C.length < 4) return null;

  const profile = (av1C[1] >> 5) & 0x07;
  const level = av1C[1] & 0x1f;
  const tier = (av1C[2] >> 7) & 0x01;
  const highBitDepth = (av1C[2] >> 6) & 0x01;
  const twelveBit = (av1C[2] >> 5) & 0x01;
  const bitDepth = twelveBit === 1 ? 12 : highBitDepth === 1 ? 10 : 8;

  return {
    profile,
    level,
    tier,
    bitDepth,
    codecString: `av01.${profile}.${String(level).padStart(2, "0")}${
      tier === 1 ? "H" : "M"
    }.${String(bitDepth).padStart(2, "0")}`,
  };
}

export interface Vp9Config {
  profile: number;
  level: number;
  bitDepth: number;
}

export function parseVpcC(vpcC: Uint8Array | null): Vp9Config | null {
  if (!vpcC || vpcC.length < 7) return null;
  const profile = vpcC[4];
  const level = vpcC[5];
  const bitDepth = (vpcC[6] >> 4) & 0x0f;
  return {
    profile,
    level,
    bitDepth: bitDepth > 0 ? bitDepth : 8,
  };
}

export function vp9CodecString(profile: number, level: number, bitDepth: number): string {
  return `vp09.${String(profile).padStart(2, "0")}.${String(level).padStart(
    2,
    "0",
  )}.${String(bitDepth).padStart(2, "0")}`;
}

export function parseAacObjectType(asc: Uint8Array | null): number | null {
  if (!asc || asc.length === 0) return null;
  try {
    const reader = new BitReader(asc);
    let objectType = reader.readBits(5);
    if (objectType === 31) objectType = 32 + reader.readBits(6);
    return objectType;
  } catch {
    return null;
  }
}

export interface EsdsConfig {
  objectTypeIndication: number | null;
  audioObjectType: number | null;
}

export function parseEsds(esds: Uint8Array | null): EsdsConfig {
  if (!esds || esds.length < 5) {
    return { objectTypeIndication: null, audioObjectType: null };
  }

  const esDescriptor = findDescriptor(esds, 4, esds.length, 0x03);
  if (!esDescriptor) return { objectTypeIndication: null, audioObjectType: null };

  // ES_Descriptor: ES_ID(2) + flags(1) + 可选依赖/URL/OCR 字段后才是 DecoderConfigDescriptor
  let position = esDescriptor.start + 2;
  if (position >= esDescriptor.end) {
    return { objectTypeIndication: null, audioObjectType: null };
  }
  const flags = esds[position];
  position += 1;
  if ((flags & 0x80) !== 0) position += 2;
  if ((flags & 0x40) !== 0) {
    if (position >= esDescriptor.end) {
      return { objectTypeIndication: null, audioObjectType: null };
    }
    position += 1 + esds[position];
  }
  if ((flags & 0x20) !== 0) position += 2;

  const decoderConfig = findDescriptor(esds, position, esDescriptor.end, 0x04);
  if (!decoderConfig) return { objectTypeIndication: null, audioObjectType: null };

  const objectTypeIndication = esds[decoderConfig.start] ?? null;
  const specificInfo = findDescriptor(
    esds,
    decoderConfig.start + 13,
    decoderConfig.end,
    0x05,
  );
  const asc = specificInfo
    ? esds.subarray(specificInfo.start, specificInfo.end)
    : null;

  return {
    objectTypeIndication,
    audioObjectType: parseAacObjectType(asc),
  };
}

function findDescriptor(
  data: Uint8Array,
  start: number,
  end: number,
  target: number,
): { start: number; end: number } | null {
  let position = start;
  while (position < end) {
    const tag = data[position];
    if (tag === undefined) return null;
    const lengthInfo = readDescriptorLength(data, position + 1, end);
    if (!lengthInfo) return null;
    const dataStart = position + 1 + lengthInfo.length;
    const dataEnd = Math.min(end, dataStart + lengthInfo.value);
    if (dataEnd < dataStart) return null;
    if (tag === target) return { start: dataStart, end: dataEnd };
    if (dataEnd <= position) return null;
    position = dataEnd;
  }
  return null;
}

function readDescriptorLength(
  data: Uint8Array,
  offset: number,
  end: number,
): { value: number; length: number } | null {
  let value = 0;
  for (let i = 0; i < 4; i++) {
    if (offset + i >= end) return null;
    const byte = data[offset + i];
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return { value, length: i + 1 };
  }
  return null;
}

function reverseBits32(value: number): number {
  let reversed = 0;
  for (let i = 0; i < 32; i++) {
    reversed = (reversed << 1) | ((value >>> i) & 1);
  }
  return reversed >>> 0;
}

function parseAvcBitDepth(description: Uint8Array): number | null {
  if (description.length < 6) return null;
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
  if (HIGH_BIT_DEPTH_AVC_PROFILES.has(profileIdc)) {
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
