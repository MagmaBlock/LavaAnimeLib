/**
 * 番剧识别范围工具。
 *
 * 范围统一规范化为 `年` 或 `年/分类`，并去掉年份末尾的「年」字，
 * 因此 `2026年/10月秋` 与 `2026/10月秋` 等价。
 */

/**
 * 规范化范围为 `2026` 或 `2026/10月秋`。
 * 非法输入（层级不是 1~2 层、年份不是四位数字）返回 null。
 */
export function normalizeAnimeScope(value: string): string | null {
  const segments = value
    .split("/")
    .map((segment) => segment.replace(/\s+/g, " ").trim())
    .filter((segment) => segment.length > 0);
  if (segments.length < 1 || segments.length > 2) return null;

  const year = segments[0].trim().replace(/年$/, "");
  if (!/^\d{4}$/.test(year)) return null;
  if (segments.length === 1) return year;

  return `${year}/${segments[1]}`;
}

/** 判断 `年/分类` 是否命中排除范围；只匹配完整年份或完整 `年/分类`。 */
export function isAnimeScopeExcluded(
  year: string,
  type: string,
  scopes: string[],
): boolean {
  const targetYear = year.trim().replace(/年$/, "");
  const targetType = type.replace(/\s+/g, " ").trim();

  for (const scope of scopes) {
    const normalized = normalizeAnimeScope(scope);
    if (!normalized) continue;

    const slash = normalized.indexOf("/");
    if (slash === -1) {
      if (normalized === targetYear) return true;
      continue;
    }
    if (normalized.slice(0, slash) !== targetYear) continue;
    if (normalized.slice(slash + 1) === targetType) return true;
  }

  return false;
}
