export type ParsedSubtitleFormat = "ass" | "ssa" | "srt" | "vtt" | "unknown";

export interface SubtitleCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface ToAssOptions {
  playResX?: number;
  playResY?: number;
  fontName?: string;
  fontSize?: number;
  marginV?: number;
  topMarginV?: number;
}

const TIMING_PATTERN =
  /(\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;

export function stripBom(text: string): string {
  return text.replace(/^\uFEFF/, "");
}

export function subtitleFormatFromFileName(name: string): ParsedSubtitleFormat {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "ass" || ext === "ssa" || ext === "srt" || ext === "vtt") {
    return ext;
  }
  return "unknown";
}

export function detectSubtitleFormat(
  text: string,
  fileName?: string,
): ParsedSubtitleFormat {
  const clean = stripBom(text);
  const head = clean.slice(0, 8192);

  if (/^\s*WEBVTT/i.test(head)) return "vtt";
  if (/\[Script Info\]/i.test(head) || /\[V4\+\s*Styles\]/i.test(head)) {
    return "ass";
  }
  if (/\[V4\s+Styles\]/i.test(head)) return "ssa";
  if (/^\s*Dialogue\s*:/im.test(head)) return "ass";
  if (TIMING_PATTERN.test(head)) {
    return /,\d{1,3}\s*-->/.test(head) ? "srt" : "vtt";
  }

  return fileName ? subtitleFormatFromFileName(fileName) : "unknown";
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parseTimestamp(value: string): number | null {
  const match = value
    .trim()
    .match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4].padEnd(3, "0").slice(0, 3));
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

function parseTimingLine(
  line: string,
): { startMs: number; endMs: number } | null {
  const [left, right] = line.split("-->");
  if (!left || !right) return null;
  const startMs = parseTimestamp(left.trim());
  const endMs = parseTimestamp(right.trim().split(/\s+/)[0] ?? "");
  if (startMs == null || endMs == null || endMs <= startMs) return null;
  return { startMs, endMs };
}

export function parseSrt(text: string): SubtitleCue[] {
  const clean = stripBom(text).replace(/\r\n?/g, "\n");
  const blocks = clean.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split("\n");
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex === -1) continue;
    const timing = parseTimingLine(lines[timingIndex]);
    if (!timing) continue;
    const cueText = lines
      .slice(timingIndex + 1)
      .join("\n")
      .replace(/^\s+|\s+$/g, "");
    if (!cueText) continue;
    cues.push({ ...timing, text: cueText });
  }

  if (!cues.length) throw new Error("SRT 中没有可用的字幕行");
  return cues;
}

export function parseVtt(text: string): SubtitleCue[] {
  const clean = stripBom(text).replace(/\r\n?/g, "\n");
  const blocks = clean.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split("\n");
    const first = (lines[0] ?? "").trim();
    if (!first) continue;
    if (/^WEBVTT/i.test(first)) continue;
    if (/^(NOTE|STYLE|REGION)\b/i.test(first)) continue;

    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex === -1) continue;
    const timing = parseTimingLine(lines[timingIndex]);
    if (!timing) continue;
    const cueText = lines
      .slice(timingIndex + 1)
      .join("\n")
      .replace(/^\s+|\s+$/g, "");
    if (!cueText) continue;
    cues.push({ ...timing, text: cueText });
  }

  if (!cues.length) throw new Error("VTT 中没有可用的字幕行");
  return cues;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x0*27;/gi, "'");
}

function convertCueText(raw: string): string {
  const protectedBlocks: string[] = [];
  let text = raw.replace(/\{\\[^{}]*\}/g, (block) => {
    const token = `\u0000ASS${protectedBlocks.length}\u0000`;
    protectedBlocks.push(block);
    return token;
  });

  // 字面量花括号不能进入 ASS 的 override 语法
  text = text.replace(/\{/g, "｛").replace(/\}/g, "｝");
  text = decodeEntities(text);

  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<i\b[^>]*>/gi, "{\\i1}")
    .replace(/<\/i>/gi, "{\\i0}")
    .replace(/<b\b[^>]*>/gi, "{\\b1}")
    .replace(/<\/b>/gi, "{\\b0}")
    .replace(/<u\b[^>]*>/gi, "{\\u1}")
    .replace(/<\/u>/gi, "{\\u0}")
    .replace(/<s\b[^>]*>/gi, "{\\s1}")
    .replace(/<\/s>/gi, "{\\s0}")
    .replace(
      /<font\b[^>]*\bcolor\s*=\s*["']?#?([0-9a-f]{6})["']?[^>]*>/gi,
      (_match, hex: string) =>
        `{\\c&H${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}&}`,
    )
    .replace(/<\/font>/gi, "{\\c&HFFFFFF&}");

  // VTT 的 <c>/<v>/<ruby>/<rt>/时间戳标签只保留文字
  text = text.replace(/<[^>]+>/g, "");

  protectedBlocks.forEach((block, index) => {
    text = text.replace(`\u0000ASS${index}\u0000`, block);
  });

  return text
    .split("\n")
    .map((line) => line.replace(/\s+$/g, ""))
    .join("\\N")
    .replace(/^\s+|\s+$/g, "");
}

function isTopCue(raw: string): boolean {
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return false;
  return lines.every(
    (line) =>
      (/^[（(].*[）)]$/.test(line) || /^\[.*\]$/.test(line)) && line.length > 2,
  );
}

export function formatAssTime(ms: number): string {
  const totalCentiseconds = Math.max(0, Math.round(ms / 10));
  const centiseconds = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  return `${hours}:${pad2(minutes)}:${pad2(seconds)}.${pad2(centiseconds)}`;
}

export function cuesToAss(
  cues: SubtitleCue[],
  options: ToAssOptions = {},
): string {
  const playResX = options.playResX ?? 1920;
  const playResY = options.playResY ?? 1080;
  const fontName = options.fontName ?? "思源黑体 CN";
  const fontSize = options.fontSize ?? 72;
  const marginV = options.marginV ?? 32;
  const topMarginV = options.topMarginV ?? 20;

  const events: string[] = [];
  for (const cue of cues) {
    const text = convertCueText(cue.text);
    if (!text) continue;
    const style = isTopCue(cue.text) ? "Top" : "Default";
    events.push(
      `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},${style},,0,0,0,,${text}`,
    );
  }

  if (!events.length) throw new Error("字幕中没有可渲染的文本");

  return `[Script Info]
; Script generated by LavaAnimeLib
Title: External Subtitle
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
PlayResX: ${playResX}
PlayResY: ${playResY}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},${fontSize},&H00FFFFFF,&H00FFFFFF,&H002A2A2A,&HFF0E0807,0,0,0,0,100,100,1,0,1,3,0,2,135,135,${marginV},1
Style: Top,${fontName},${Math.round(fontSize * 0.89)},&H00FFFFFF,&H00FFFFFF,&H000A0A0A,&HFF0E0807,0,0,0,0,100,100,1,0,1,3,0,8,135,135,${topMarginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("\n")}
`;
}

export function convertSubtitleToAss(
  text: string,
  format: ParsedSubtitleFormat,
  options: ToAssOptions = {},
): string {
  const clean = stripBom(text);
  if (!clean.trim()) throw new Error("字幕文件为空");

  let actualFormat = format;
  const detected = detectSubtitleFormat(clean);
  if (detected !== "unknown") actualFormat = detected;

  if (actualFormat === "ass" || actualFormat === "ssa") return clean;
  if (actualFormat === "srt") return cuesToAss(parseSrt(clean), options);
  if (actualFormat === "vtt") return cuesToAss(parseVtt(clean), options);
  throw new Error("无法识别的字幕格式");
}
