import { describe, expect, it } from "vitest";
import {
  decodeSubtitleBuffer,
  looksLikeSubtitle,
} from "../composables/subtitle-encoding";

function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, "");
  const bytes = new Uint8Array(clean.length / 2);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function utf16be(text: string): Uint8Array {
  const le = Buffer.from(text, "utf16le");
  const be = new Uint8Array(le.length);
  for (let index = 0; index < le.length; index += 2) {
    be[index] = le[index + 1];
    be[index + 1] = le[index];
  }
  return be;
}

describe("decodeSubtitleBuffer", () => {
  const srt = "1\n00:00:01,000 --> 00:00:02,000\n你好\n";

  it("decodes UTF-8 with BOM", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from(srt, "utf8")]);
    const result = decodeSubtitleBuffer(bytes);
    expect(result.encoding).toBe("utf-8-bom");
    expect(result.text).toContain("你好");
  });

  it("decodes UTF-16LE with BOM", () => {
    const bytes = new Uint8Array([
      0xff,
      0xfe,
      ...Buffer.from(srt, "utf16le"),
    ]);
    const result = decodeSubtitleBuffer(bytes);
    expect(result.encoding).toBe("utf-16le");
    expect(result.text).toContain("你好");
  });

  it("decodes UTF-16BE with BOM", () => {
    const bytes = new Uint8Array([0xfe, 0xff, ...utf16be(srt)]);
    const result = decodeSubtitleBuffer(bytes);
    expect(result.encoding).toBe("utf-16be");
    expect(result.text).toContain("你好");
  });

  it("decodes GBK/GB18030 subtitles", () => {
    const bytes = fromHex(
      "310a30303a30303a30312c303030202d2d3e2030303a30303a30322c3030300ac4e3bac30a",
    );
    const result = decodeSubtitleBuffer(bytes);
    expect(result.text).toContain("-->");
    expect(result.text).toContain("你好");
  });

  it("decodes Big5 subtitles", () => {
    const bytes = fromHex(
      "310a30303a30303a30312c303030202d2d3e2030303a30303a30322c3030300aa741a66e0a",
    );
    const result = decodeSubtitleBuffer(bytes);
    expect(result.text).toContain("-->");
    expect(result.text).toContain("你好");
  });

  it("keeps plain UTF-8 unchanged", () => {
    const result = decodeSubtitleBuffer(new TextEncoder().encode(srt));
    expect(result.encoding).toBe("utf-8");
    expect(result.text).toContain("你好");
  });
});

describe("looksLikeSubtitle", () => {
  it("recognises SRT/ASS/VTT markers", () => {
    expect(looksLikeSubtitle("1\n00:00:01,000 --> 00:00:02,000\nx")).toBe(true);
    expect(looksLikeSubtitle("[Script Info]\nTitle: x")).toBe(true);
    expect(looksLikeSubtitle("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nx")).toBe(true);
    expect(looksLikeSubtitle("plain text")).toBe(false);
  });
});
