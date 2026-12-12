import { describe, expect, it } from "vitest";
import { probeMediaMetadata } from "../../common/media/media-probe.js";
import {
  PROBE_HEAD_BYTES,
  ProbeRangeSource,
} from "../../common/media/range-source.js";

interface RangeCall {
  start: number;
  end: number;
}

function createBufferDriver(buffer: Buffer) {
  const calls: RangeCall[] = [];
  let fetchedBytes = 0;
  const driver = {
    type: "alist",
    list: async () => [],
    getDownloadUrl: () => "",
    readRange: async (
      _path: string,
      options: { start: number; end?: number; maxBytes?: number },
    ) => {
      const start = options.start;
      const end = Math.min(options.end ?? buffer.length - 1, buffer.length - 1);
      calls.push({ start, end });
      const data = buffer.subarray(start, end + 1);
      fetchedBytes += data.length;
      return {
        data,
        start,
        end: start + data.length - 1,
        totalSize: buffer.length,
        status: 206,
        truncated: false,
      };
    },
  };
  return {
    driver,
    calls,
    getFetchedBytes: () => fetchedBytes,
  };
}

async function probeBuffer(buffer: Buffer) {
  const { driver, calls, getFetchedBytes } = createBufferDriver(buffer);
  const source = await ProbeRangeSource.open(driver as never, "/test/file", buffer.length);
  const result = await probeMediaMetadata(source);
  return { result, calls, fetched: getFetchedBytes() };
}

function ebmlIdBytes(id: number): Buffer {
  const bytes: number[] = [];
  let value = id;
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return Buffer.from(bytes);
}

function ebmlSize(value: number): Buffer {
  for (let length = 1; length <= 8; length += 1) {
    const max = 2 ** (7 * length) - 1;
    if (value <= max) {
      const buffer = Buffer.alloc(length);
      let remaining = value;
      for (let i = length - 1; i >= 0; i -= 1) {
        buffer[i] = remaining & 0xff;
        remaining = Math.floor(remaining / 256);
      }
      buffer[0] |= 0x80 >> (length - 1);
      return buffer;
    }
  }
  throw new Error("EBML 尺寸过大");
}

function el(id: number, data: Buffer): Buffer {
  return Buffer.concat([ebmlIdBytes(id), ebmlSize(data.length), data]);
}

function uintEl(id: number, value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value;
  do {
    bytes.unshift(remaining & 0xff);
    remaining = Math.floor(remaining / 256);
  } while (remaining > 0);
  return el(id, Buffer.from(bytes));
}

function stringEl(id: number, value: string): Buffer {
  return el(id, Buffer.from(value, "utf8"));
}

function floatEl(id: number, value: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeDoubleBE(value, 0);
  return el(id, buffer);
}

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const TRACK_ENTRY = 0xae;
const ATTACHMENTS = 0x1941a469;
const ATTACHED_FILE = 0x61a7;
const CLUSTER = 0x1f43b675;

function buildEbmlHeader(docType: string): Buffer {
  return el(
    EBML,
    Buffer.concat([
      uintEl(0x4286, 1),
      uintEl(0x42f7, 1),
      uintEl(0x42f2, 4),
      uintEl(0x42f3, 8),
      stringEl(0x4282, docType),
      uintEl(0x4287, 4),
      uintEl(0x4285, 2),
    ]),
  );
}

function buildAv1Mkv(attachmentBytes: number, docType = "matroska"): Buffer {
  const av1C = Buffer.from([0x81, 0x08, 0x4c, 0x00]);
  const opusHead = Buffer.alloc(19);
  opusHead.write("OpusHead", 0, "latin1");
  opusHead[8] = 1;
  opusHead[9] = 2;
  opusHead.writeUInt32LE(48000, 12);

  const videoTrack = el(
    TRACK_ENTRY,
    Buffer.concat([
      uintEl(0xd7, 1),
      uintEl(0x83, 1),
      uintEl(0x88, 1),
      stringEl(0x86, "V_AV1"),
      el(0x63a2, av1C),
      el(
        0xe0,
        Buffer.concat([
          uintEl(0xb0, 1920),
          uintEl(0xba, 1080),
          el(0x55b0, uintEl(0x55b2, 10)),
        ]),
      ),
    ]),
  );

  const audioTrack = el(
    TRACK_ENTRY,
    Buffer.concat([
      uintEl(0xd7, 2),
      uintEl(0x83, 2),
      uintEl(0x88, 1),
      stringEl(0x86, "A_OPUS"),
      el(0x63a2, opusHead),
      el(
        0xe1,
        Buffer.concat([floatEl(0xb5, 48000), uintEl(0x9f, 2)]),
      ),
      stringEl(0x22b59c, "jpn"),
      stringEl(0x536e, "Japanese"),
    ]),
  );

  const subtitleTrack = el(
    TRACK_ENTRY,
    Buffer.concat([
      uintEl(0xd7, 3),
      uintEl(0x83, 0x11),
      uintEl(0x88, 0),
      stringEl(0x86, "S_TEXT/ASS"),
      stringEl(0x22b59c, "chi"),
      stringEl(0x536e, "简体中文"),
    ]),
  );

  const info = el(
    INFO,
    Buffer.concat([
      uintEl(0x2ad7b1, 1_000_000),
      floatEl(0x4489, 12_000),
    ]),
  );

  const attachments =
    attachmentBytes > 0
      ? el(
          ATTACHMENTS,
          el(
            ATTACHED_FILE,
            Buffer.concat([
              stringEl(0x466e, "font.ttf"),
              stringEl(0x4660, "font/ttf"),
              el(0x465c, Buffer.alloc(attachmentBytes)),
            ]),
          ),
        )
      : Buffer.alloc(0);

  const segment = el(
    SEGMENT,
    Buffer.concat([info, el(TRACKS, Buffer.concat([videoTrack, audioTrack, subtitleTrack])), attachments]),
  );

  return Buffer.concat([buildEbmlHeader(docType), segment]);
}

describe("Matroska 结构化解析", () => {
  it("包含 25.8MB 内封字体的 MKV 只读头部即可完整解析", async () => {
    const attachmentBytes = 25.8 * 1024 * 1024;
    const buffer = buildAv1Mkv(attachmentBytes);
    const { result, calls, fetched } = await probeBuffer(buffer);

    expect(result.container).toBe("mkv");
    expect(result.durationMs).toBe(12_000);
    expect(result.video).toMatchObject({
      codec: "av1",
      codecString: "av01.0.08M.10",
      profile: "Main",
      bitDepth: 10,
      width: 1920,
      height: 1080,
    });
    expect(result.audio[0]).toMatchObject({
      codec: "opus",
      codecString: "opus",
      channels: 2,
      language: "jpn",
      default: true,
    });
    expect(result.subtitles[0]).toMatchObject({
      codec: "ass",
      codecString: "S_TEXT/ASS",
      language: "chi",
      default: false,
      title: "简体中文",
    });
    expect(result.status).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(fetched).toBeLessThan(512 * 1024);
  });

  it("WebM DocType 应识别为 webm 容器", async () => {
    const { result } = await probeBuffer(buildAv1Mkv(0, "webm"));

    expect(result.container).toBe("webm");
    expect(result.video?.codec).toBe("av1");
    expect(result.status).toBe("ok");
  });
});

const MVP4_MAGIC = "mp4";

function box(type: string, ...payload: Buffer[]): Buffer {
  const data = Buffer.concat(payload);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + data.length, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, data]);
}

function fullBox(type: string, version: number, flags: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(((version & 0xff) << 24) | (flags & 0xffffff), 0);
  return box(type, header, payload);
}

function ftyp(): Buffer {
  const payload = Buffer.concat([
    Buffer.from("isom", "latin1"),
    Buffer.from([0, 0, 2, 0]),
    Buffer.from("isomiso2avc1mp41", "latin1"),
  ]);
  return box("ftyp", payload);
}

function mkMvhd(timescale: number, duration: number): Buffer {
  const buffer = Buffer.alloc(100);
  buffer.writeUInt32BE(timescale, 12);
  buffer.writeUInt32BE(duration, 16);
  return box("mvhd", buffer);
}

function mkTkhd(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(84);
  buffer.writeUInt32BE(width * 65536, 76);
  buffer.writeUInt32BE(height * 65536, 80);
  return box("tkhd", buffer);
}

function packLanguage(code: string): number {
  return (
    (((code.charCodeAt(0) - 0x60) & 0x1f) << 10) |
    (((code.charCodeAt(1) - 0x60) & 0x1f) << 5) |
    ((code.charCodeAt(2) - 0x60) & 0x1f)
  );
}

function mkMdhd(language: string): Buffer {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(90000, 12);
  buffer.writeUInt32BE(2160000, 16);
  buffer.writeUInt16BE(packLanguage(language), 20);
  return box("mdhd", buffer);
}

function mkHdlr(handler: string): Buffer {
  const buffer = Buffer.alloc(24);
  buffer.write(handler, 8, "latin1");
  return box("hdlr", buffer);
}

function mkStsd(entry: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(1, 4);
  return box("stsd", header, entry);
}

function mkVisualEntry(
  type: string,
  width: number,
  height: number,
  children: Buffer[],
): Buffer {
  const buffer = Buffer.alloc(78);
  buffer.writeUInt16BE(1, 6);
  buffer.writeUInt16BE(width, 24);
  buffer.writeUInt16BE(height, 26);
  buffer.writeUInt16BE(0x18, 74);
  return box(type, buffer, ...children);
}

function mkAudioEntry(channels: number, sampleRate: number, children: Buffer[]): Buffer {
  const buffer = Buffer.alloc(28);
  buffer.writeUInt16BE(1, 6);
  buffer.writeUInt16BE(channels, 16);
  buffer.writeUInt16BE(16, 18);
  buffer.writeUInt32BE(sampleRate * 65536, 24);
  return box("mp4a", buffer, ...children);
}

function mkAvcC(): Buffer {
  const sps = Buffer.from([0x67, 0x64, 0x00, 0x1e, 0xac]);
  const data = Buffer.concat([
    Buffer.from([1, 0x64, 0x00, 0x1e, 0xff, 0xe1, 0x00, sps.length]),
    sps,
    Buffer.from([0x00]),
  ]);
  return box("avcC", data);
}

function mkHvcC(): Buffer {
  const data = Buffer.alloc(23);
  data[0] = 1;
  data[1] = 0x02;
  data[2] = 0x60;
  data[6] = 0x90;
  data[12] = 0x78;
  data[16] = 0xfd;
  data[17] = 0x02;
  data[18] = 0x02;
  return box("hvcC", data);
}

function descriptor(tag: number, payload: Buffer): Buffer {
  if (payload.length >= 0x80) throw new Error("测试描述符过长");
  return Buffer.concat([Buffer.from([tag, payload.length]), payload]);
}

function mkEsds(): Buffer {
  const asc = Buffer.from([0x12, 0x10]);
  const dsi = descriptor(0x05, asc);
  const decoderConfig = descriptor(
    0x04,
    Buffer.concat([
      Buffer.from([0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      dsi,
    ]),
  );
  const es = descriptor(
    0x03,
    Buffer.concat([Buffer.from([0x00, 0x00, 0x00]), decoderConfig]),
  );
  return fullBox("esds", 0, 0, es);
}

function buildStbl(sampleEntry: Buffer, giantTableBytes: number): Buffer {
  const stsd = mkStsd(sampleEntry);
  const giantStsz = box("stsz", Buffer.alloc(giantTableBytes));
  return box("stbl", stsd, giantStsz);
}

function buildTrak(options: {
  handler: "vide" | "soun";
  language: string;
  width: number;
  height: number;
  sampleEntry: Buffer;
  giantTableBytes: number;
}): Buffer {
  const stbl = buildStbl(options.sampleEntry, options.giantTableBytes);
  const minf = box(
    "minf",
    box(options.handler === "vide" ? "vmhd" : "smhd", Buffer.alloc(8)),
    box("dinf", Buffer.alloc(8)),
    stbl,
  );
  const mdia = box("mdia", mkMdhd(options.language), mkHdlr(options.handler), minf);
  return box("trak", mkTkhd(options.width, options.height), mdia);
}

function buildMp4(options: {
  moovAtHead: boolean;
  video: "avc1" | "hvc1";
  giantTableBytes: number;
}): Buffer {
  const videoEntry =
    options.video === "avc1"
      ? mkVisualEntry("avc1", 1920, 1080, [mkAvcC()])
      : mkVisualEntry("hvc1", 1920, 1080, [mkHvcC()]);
  const audioEntry = mkAudioEntry(2, 48000, [mkEsds()]);

  const moov = box(
    "moov",
    mkMvhd(1000, 24000),
    buildTrak({
      handler: "vide",
      language: "eng",
      width: 1920,
      height: 1080,
      sampleEntry: videoEntry,
      giantTableBytes: options.giantTableBytes,
    }),
    buildTrak({
      handler: "soun",
      language: "jpn",
      width: 0,
      height: 0,
      sampleEntry: audioEntry,
      giantTableBytes: options.giantTableBytes,
    }),
  );

  const mdat = box("mdat", Buffer.alloc(1024 * 1024));
  return options.moovAtHead
    ? Buffer.concat([ftyp(), moov, mdat])
    : Buffer.concat([ftyp(), mdat, moov]);
}

describe("ISOBMFF 结构化解析", () => {
  it("moov 在头部、含 8MB 巨型采样表的 MP4 应跳过 stsz 并低于 1MB", async () => {
    const buffer = buildMp4({
      moovAtHead: true,
      video: "avc1",
      giantTableBytes: 8 * 1024 * 1024,
    });
    const { result, fetched } = await probeBuffer(buffer);

    expect(result.container).toBe(MVP4_MAGIC);
    expect(result.durationMs).toBe(24_000);
    expect(result.video).toMatchObject({
      codec: "avc",
      codecString: "avc1.64001e",
      profile: "High",
      bitDepth: 8,
      width: 1920,
      height: 1080,
    });
    expect(result.audio[0]).toMatchObject({
      codec: "aac",
      codecString: "mp4a.40.2",
      channels: 2,
      language: "jpn",
      default: true,
    });
    expect(result.status).toBe("ok");
    expect(fetched).toBeLessThan(1024 * 1024);
  });

  it("moov 在尾部、含 8MB 巨型采样表的 MP4 应精准定位并低于 1MB", async () => {
    const buffer = buildMp4({
      moovAtHead: false,
      video: "hvc1",
      giantTableBytes: 8 * 1024 * 1024,
    });
    const { result, fetched, calls } = await probeBuffer(buffer);

    expect(result.container).toBe(MVP4_MAGIC);
    expect(result.video).toMatchObject({
      codec: "hevc",
      profile: "Main 10",
      bitDepth: 10,
      width: 1920,
      height: 1080,
    });
    expect(result.video?.codecString).toMatch(/^hvc1\.2\.6\.L120/);
    expect(result.audio[0]?.codecString).toBe("mp4a.40.2");
    expect(result.status).toBe("ok");
    expect(fetched).toBeLessThan(1024 * 1024);
    expect(calls[0]).toMatchObject({ start: 0, end: PROBE_HEAD_BYTES - 1 });
  });
});
