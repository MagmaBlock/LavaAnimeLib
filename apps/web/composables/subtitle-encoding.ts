export interface DecodedSubtitle {
  text: string;
  encoding: string;
}

const UTF8_BOM = [0xef, 0xbb, 0xbf];

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  return prefix.every((value, index) => bytes[index] === value);
}

function decode(
  bytes: Uint8Array,
  encoding: string,
  fatal = false,
): string | null {
  try {
    return new TextDecoder(encoding, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

export function looksLikeSubtitle(text: string): boolean {
  if (!text.trim()) return false;
  if (/-->/.test(text)) return true;
  if (/\[Script Info\]/i.test(text)) return true;
  if (/\[V4\+?\s*Styles?\]/i.test(text)) return true;
  if (/^\s*WEBVTT/i.test(text)) return true;
  if (/^\s*Dialogue\s*:/im.test(text)) return true;
  return false;
}

function scoreText(text: string): number {
  if (!text) return -1000;
  let score = 0;
  if (/-->/.test(text)) score += 30;
  if (/\[Script Info\]/i.test(text)) score += 40;
  if (/\[V4\+?\s*Styles?\]/i.test(text)) score += 20;
  if (/^\s*WEBVTT/i.test(text)) score += 30;
  if (/^\s*Dialogue\s*:/im.test(text)) score += 20;
  const replacement = (text.match(/\uFFFD/g) ?? []).length;
  score -= replacement * 8;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  score += Math.min(cjk, 200) / 20;
  return score;
}

/**
 * 解码外挂字幕。字幕组常见的 GBK/Big5/UTF-16 都能处理；
 * 无法判断时退回 UTF-8（非 fatal）。
 */
export function decodeSubtitleBuffer(
  input: ArrayBuffer | Uint8Array,
): DecodedSubtitle {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (startsWith(bytes, UTF8_BOM)) {
    return {
      text: new TextDecoder("utf-8").decode(bytes.subarray(3)),
      encoding: "utf-8-bom",
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: new TextDecoder("utf-16le").decode(bytes.subarray(2)),
      encoding: "utf-16le",
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: new TextDecoder("utf-16be").decode(bytes.subarray(2)),
      encoding: "utf-16be",
    };
  }

  const utf8 = decode(bytes, "utf-8", true);
  if (utf8 !== null && (looksLikeSubtitle(utf8) || !/\uFFFD/.test(utf8))) {
    return { text: utf8, encoding: "utf-8" };
  }

  const candidates: Array<{ encoding: string; text: string }> = [];
  for (const encoding of [
    "gb18030",
    "big5",
    "shift_jis",
    "utf-16le",
    "utf-16be",
  ]) {
    const text = decode(bytes, encoding, false);
    if (text !== null) candidates.push({ encoding, text });
  }

  candidates.sort((a, b) => scoreText(b.text) - scoreText(a.text));
  if (candidates.length && scoreText(candidates[0].text) > 0) {
    return candidates[0];
  }

  return {
    text: new TextDecoder("utf-8").decode(bytes),
    encoding: "utf-8",
  };
}
