import { describe, expect, it } from "vitest";
import {
  convertSubtitleToAss,
  cuesToAss,
  detectSubtitleFormat,
  formatAssTime,
  parseSrt,
  parseVtt,
} from "../composables/subtitle-format";

describe("parseSrt", () => {
  it("parses multi-line cues and keeps line breaks", () => {
    const cues = parseSrt(
      "1\n00:00:01,000 --> 00:00:03,500\n你好世界\nこんにちは世界\n\n2\n00:00:04,000 --> 00:00:05,000\nHello\n",
    );
    expect(cues).toHaveLength(2);
    expect(cues[0].text).toBe("你好世界\nこんにちは世界");
    expect(cues[1].startMs).toBe(4000);
  });

  it("does not crash on an unmatched parenthesis", () => {
    const cues = parseSrt(
      "1\n00:00:01,000 --> 00:00:02,000\n（这是一句没有右括号的台词\n第二行\n",
    );
    expect(cues[0].text).toContain("没有右括号");
  });
});

describe("cuesToAss", () => {
  it("keeps bilingual lines separate instead of merging them", () => {
    const ass = cuesToAss([
      { startMs: 1000, endMs: 3000, text: "你好世界\nこんにちは世界" },
    ]);
    expect(ass).toContain("你好世界\\Nこんにちは世界");
    expect(ass).not.toContain("你好世界　こんにちは世界");
  });

  it("formats timestamps beyond 10 hours correctly", () => {
    const ass = cuesToAss([
      { startMs: 36_000_000, endMs: 36_002_000, text: "Long video" },
    ]);
    expect(ass).toContain("10:00:00.00,10:00:02.00");
    expect(formatAssTime(36_000_000)).toBe("10:00:00.00");
  });

  it("converts common HTML tags and escapes literal braces", () => {
    const ass = cuesToAss([
      {
        startMs: 0,
        endMs: 1000,
        text: '<i>Hello</i> <font color="#FF0000">红</font> {literal} {\\an8}',
      },
    ]);
    expect(ass).toContain("{\\i1}Hello{\\i0}");
    expect(ass).toContain("{\\c&H0000FF&}红{\\c&HFFFFFF&}");
    expect(ass).toContain("｛literal｝");
    expect(ass).toContain("{\\an8}");
  });
});

describe("VTT and format sniffing", () => {
  it("parses VTT cues and ignores settings", () => {
    const cues = parseVtt(
      "WEBVTT\n\n00:00:01.000 --> 00:00:02.500 align:start position:10%\n你好\n",
    );
    expect(cues[0].startMs).toBe(1000);
    expect(cues[0].endMs).toBe(2500);
    expect(cues[0].text).toBe("你好");
  });

  it("sniffs an SRT file misnamed as .ass", () => {
    const srt = "1\n00:00:01,000 --> 00:00:02,000\nHello\n";
    const ass = convertSubtitleToAss(srt, "ass");
    expect(ass).toContain("[Script Info]");
    expect(ass).toContain("Dialogue: 0,0:00:01.00,0:00:02.00");
  });

  it("detects formats from content", () => {
    expect(detectSubtitleFormat("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nx")).toBe("vtt");
    expect(detectSubtitleFormat("[Script Info]\nTitle: x")).toBe("ass");
    expect(detectSubtitleFormat("1\n00:00:01,000 --> 00:00:02,000\nx")).toBe("srt");
  });

  it("throws on empty or invalid content", () => {
    expect(() => convertSubtitleToAss("", "srt")).toThrow();
    expect(() => convertSubtitleToAss("not a subtitle", "unknown")).toThrow();
  });
});
