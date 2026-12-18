const DUAL_EPISODE_PATTERN = /^\s*(\d{1,4})\s*\/\s*(\d{1,4})\s*$/;

/**
 * 前端轻量版集号归一化（与 server episode-normalize 保持同一规则），
 * 用于把历史记录里的季内集号映射到详情页的绝对集号空间。
 */
export function normalizeWebEpisodeNumber(
  input: string | number | null | undefined,
  start: number | null | undefined
): string | null {
  if (input == null || input === "") return null;
  const raw = typeof input === "number" ? String(input) : String(input).trim();
  if (!raw) return null;

  const startNumber =
    start != null && Number.isInteger(start) && start > 1 ? start : 1;

  const dual = DUAL_EPISODE_PATTERN.exec(raw);
  if (dual) {
    const a = Number.parseInt(dual[1]!, 10);
    const b = Number.parseInt(dual[2]!, 10);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1) return null;
    if (a === b) return normalizeSimple(String(a), startNumber);
    if (b === a + startNumber - 1) return String(b);
    if (a === b + startNumber - 1) return String(a);
    return normalizeSimple(String(a), startNumber);
  }

  return normalizeSimple(raw, startNumber);
}

function normalizeSimple(raw: string, start: number): string {
  if (start <= 1) return raw;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw;
  const intPart = Number.parseInt(match[1]!, 10);
  if (!Number.isFinite(intPart) || intPart < 1 || intPart >= start) return raw;
  const newInt = intPart + (start - 1);
  return match[2] != null ? `${newInt}.${match[2]}` : String(newInt);
}

/**
 * 判断观看历史中的集号是否匹配目标集号：
 * 同时兼容字符串直等、前导零（"01" vs "1"）、episode_start 归一化与双编号。
 */
export function episodeNumbersMatch(
  recordEpisode: string | number | null | undefined,
  targetEpisode: string | number | null | undefined,
  start: number | null | undefined
): boolean {
  if (recordEpisode == null || targetEpisode == null) return false;
  const leftRaw = String(recordEpisode).trim();
  const rightRaw = String(targetEpisode).trim();
  if (!leftRaw || !rightRaw) return false;
  if (leftRaw === rightRaw) return true;

  const left = normalizeWebEpisodeNumber(leftRaw, start);
  const right = normalizeWebEpisodeNumber(rightRaw, start);
  if (left == null || right == null) return false;
  if (left === right) return true;

  const leftNumber = Number(left);
  const rightNumber = Number(right);
  return (
    Number.isFinite(leftNumber) &&
    Number.isFinite(rightNumber) &&
    leftNumber === rightNumber
  );
}