/** 年目录: 2024 / 2024年 */
export const ANIME_YEAR_PATTERN = /^\d{4}(?:年)?$/;
/** 番剧目录名末尾的 Bangumi ID */
export const ANIME_BGMID_SUFFIX_PATTERN = /(\d+)\s*$/;
/** 番剧目录在 file_index 中的固定层级: /年/分类/番剧 */
export const ANIME_DIR_DEPTH = 3;
/** 非 Bangumi 作品的哨兵 ID, 不参与 Bangumi 缓存查询与同 ID 冲突检查 */
export const ANIME_BGMID_SENTINEL = "000000";

/** 可从目录名标题中剥离的技术标记; 只列白名单, 保留其它方括号内容 */
export const ANIME_TECHNICAL_TAG_PATTERN =
  /\[(?:NSFW|BDRip|Ma10p|WEBRip|HEVC|10bit|1080p|2160p)\]/gi;
export const ANIME_NSFW_TAG_PATTERN = /\[NSFW\]/i;

export class AnimeIdentityValidationError extends Error {}

export interface AnimeDirectory {
  /** 归一化目录路径 /年/分类/番剧 */
  path: string;
  year: string;
  type: string;
  name: string;
  bgmid: string;
  title: string;
  nsfw: 0 | 1;
}

export interface DerivedAnimeFields {
  /** 目录名末尾的 Bangumi ID; 没有末尾数字时为 null */
  bgmid: string | null;
  /** 去掉末尾 bgmid 与技术标记后的目录标题; 可能为空 */
  title: string;
  nsfw: 0 | 1;
}

/** key 比较时压缩空白, 但不改变存储值。 */
export function normalizeAnimeKeyPart(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** key 比较时把 `2026年` 与 `2026` 视为同一年; 存储值保持原样。 */
export function normalizeAnimeYear(value: string): string {
  return normalizeAnimeKeyPart(value).replace(/年$/, "");
}

/**
 * 番剧身份 key: 年/分类/目录名。
 * 只用于应用层查重与目录对账, 不对数据库加唯一约束。
 */
export function buildAnimeIdentityKey(
  year: string,
  type: string,
  name: string,
): string {
  return [
    normalizeAnimeYear(year),
    normalizeAnimeKeyPart(type),
    normalizeAnimeKeyPart(name),
  ].join("/");
}

export function buildAnimeGroupKey(year: string, type: string): string {
  return `${normalizeAnimeYear(year)}/${normalizeAnimeKeyPart(type)}`;
}

export function cleanAnimeDirectoryTitle(value: string): string {
  return value
    .replace(ANIME_TECHNICAL_TAG_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 从任意名称中提取末尾 bgmid 与目录派生标题; 不要求必须是目录结构。 */
export function deriveAnimeFieldsFromName(name: string): DerivedAnimeFields {
  const match = name.match(ANIME_BGMID_SUFFIX_PATTERN);
  const suffixIndex = match?.index ?? name.length;
  return {
    bgmid: match?.[1] ?? null,
    title: cleanAnimeDirectoryTitle(name.slice(0, suffixIndex)),
    nsfw: ANIME_NSFW_TAG_PATTERN.test(name) ? 1 : 0,
  };
}

/**
 * 从番剧目录路径解析 year / type / name / bgmid / title / nsfw。
 * 只接受 /年/分类/番剧名+末尾数字 的固定结构。
 */
export function parseAnimeDirectory(path: string): AnimeDirectory | null {
  const segments = path.split("/").filter((segment) => segment.length > 0);
  if (segments.length !== ANIME_DIR_DEPTH) return null;

  const [year, type, name] = segments;
  if (!ANIME_YEAR_PATTERN.test(year)) return null;

  const match = name.match(ANIME_BGMID_SUFFIX_PATTERN);
  if (!match) return null;

  // 保留原始数字串: 生产库用 000000 作为非 Bangumi 作品哨兵
  const bgmid = match[1];
  const derived = deriveAnimeFieldsFromName(name);
  if (!derived.title) return null;

  return {
    path: `/${year}/${type}/${name}`,
    year,
    type,
    name,
    bgmid,
    title: derived.title,
    nsfw: derived.nsfw,
  };
}

/** 校验并返回去掉首尾空白的年份; 允许 `2026` 与 `2026年`。 */
export function validateAnimeYear(value: string): string {
  const year = value.trim();
  if (!ANIME_YEAR_PATTERN.test(year)) {
    throw new AnimeIdentityValidationError("year 格式应为 2026 或 2026年");
  }
  return year;
}

/** 校验并返回去掉首尾空白的名称; 空字符串非法。 */
export function validateAnimeText(
  value: string,
  field: "year" | "type" | "name",
): string {
  const text = value.trim();
  if (!text) throw new AnimeIdentityValidationError(`${field} 不能为空`);
  return text;
}

/** 空字符串按 null 处理; 非空值必须是纯数字。 */
export function normalizeAnimeBgmid(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const bgmid = value.trim();
  if (!bgmid) return null;
  if (!/^\d+$/.test(bgmid)) {
    throw new AnimeIdentityValidationError("bgmid 必须是纯数字或留空");
  }
  return bgmid;
}

/** 空字符串按 null 处理; 其余去掉首尾空白。 */
export function normalizeAnimeOptionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const text = value.trim();
  return text ? text : null;
}

export function isAnimeSentinelBgmid(value: string | null | undefined): boolean {
  return value === ANIME_BGMID_SENTINEL;
}
