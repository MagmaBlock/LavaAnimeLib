import parseFileName from "anime-file-parser";
import type { FileParseResult } from "@lavaanime/shared";

/**
 * 首页「近期更新」专用的文件名解析补丁。
 *
 * anime-file-parser 已归档，且在若干发布组/季标组合下会：
 * - 把首个方括号里的发布组当成 animeTitle，groups 留空；
 * - 把 `【10月】` 这类季标当成发布组；
 * - 对 `【10月】标题 10【无修】` 这种中文括号格式解析不出集号；
 * - 把 `Movie 28` 里的序号当成集号。
 *
 * 这里只做「最近更新」展示所需的最小修正，不改动 file / file-aggregate /
 * history 等其它调用方的解析结果。
 */

const FIRST_BLOCK_PATTERN = /^\s*[\[【]\s*([^\]】]+?)\s*[\]】]/;
const SEASON_MONTH_PATTERN = /^\d{1,2}\s*月$/;
const MOVIE_PATTERN = /\bmovie\s*\d+\b|剧场版|劇場版|映画/i;
const EXPLICIT_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(?:ep?|e)\s*\d{1,4}(?![a-z0-9])|\bs\d{1,2}e\d{1,4}\b|第\s*\d{1,4}\s*[话話集]/i;
const TRAILING_BRACKET_PATTERN = /\s*[\[【][^\]】]*[\]】]\s*$/;
const RESOLUTION_OR_YEAR = new Set([
  360, 480, 540, 576, 720, 1080, 1440, 2160,
]);
const EPISODE_MARKER_SUFFIX_PATTERN =
  /\s+(?:S\d{1,2}E\d{1,4}|EP?\s*\d{1,4})(?:\s+.*)?\s*$/i;

/**
 * 真正的特典/非正片子目录：命中目录段时，里面的单集文件一律不按本篇集数处理。
 * 注意不要在这里加 batch/complete/合集/全集：整季打包目录里通常仍是逐集文件。
 */
const SPECIAL_DIRECTORY_PATTERN =
  /(?:^|[^a-z0-9])(?:sps|sp\d*|specials?|ovas?|ova\d*|oads?|oad\d*|ncop\d*|nced\d*|pv\d*|cm\d*|extras?|bonus|menu|scans?|cds|cd\d*|fonts?|previews?|trailers?|oped|op|ed)(?:[^a-z0-9]|$)|特典|映像特典|无字幕/i;

/**
 * 单个文件名里的特典/合集标记（不含合集/全集，后者需要额外结合集数区间判断）。
 */
const SPECIAL_FILE_PATTERN =
  /(^|[^a-z0-9])(sps|sp\d*|specials?|ova\d*|ovas?|oad\d*|oads?|ncop\d*|nced\d*|pv\d*|cm\d*|batch|complete)([^a-z0-9]|$)|特典|映像特典|无字幕/i;

const COLLECTION_KEYWORD_PATTERN = /合集|全集/;
const EPISODE_RANGE_PATTERN = /\d{1,4}\s*[-~～至到]\s*\d{1,4}/;

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]{1,8}$/i, "");
}

/** 去掉尾部连续的 [tags] / 【tags】，保留标题里的内容。 */
function stripTrailingTags(value: string): string {
  let result = value.trim();
  while (TRAILING_BRACKET_PATTERN.test(result)) {
    result = result.replace(TRAILING_BRACKET_PATTERN, "").trim();
  }
  return result;
}

function shouldIgnoreEpisodeNumber(value: number): boolean {
  if (!Number.isInteger(value) || value < 1 || value > 1999) return true;
  if (RESOLUTION_OR_YEAR.has(value)) return true;
  if (value >= 1900 && value <= 2099) return true;
  return false;
}

/**
 * 从「去掉首个方括号块」后的文本里找标题。
 * 只用于 parser 把发布组/季标错当标题、或完全没找到标题的场景。
 */
function extractTitle(fileName: string): string | null {
  let rest = stripExtension(fileName).replace(FIRST_BLOCK_PATTERN, "").trim();
  rest = stripTrailingTags(rest);

  const cutPattern =
    /\s*-\s*\d{1,4}(?:\.\d+)?(?=\s|$|[\[(（【])|\s*[\[【]\s*\d{1,4}(?:\.\d+)?\s*[\]】]|\s+S\d{1,2}E\d{1,4}\b|\s+第\s*\d{1,4}\s*[话話集]|\s+EP?\s*\d{1,4}\b|\s+\d{1,4}(?:\.\d+)?\s*$/i;
  const cut = cutPattern.exec(rest)?.index ?? rest.length;
  let title = rest.slice(0, cut).trim();
  title = title.replace(/[\s\-_~—]+$/g, "").replace(/\s+/g, " ").trim();

  if (!title || /^\d+(?:\.\d+)?$/.test(title)) return null;
  return title;
}

/** 从文件名里兜底提取集号；仅当 parser 没解析出集号时调用。 */
function extractEpisode(fileName: string): string | null {
  const name = stripExtension(fileName);

  const explicitPatterns = [
    /\bS\d{1,2}E(\d{1,4})\b/i,
    /第\s*(\d{1,4})\s*[话話集]/,
    /(?:^|[^a-z0-9])EP?\s*(\d{1,4})(?![a-z0-9])/i,
    /[\[【]\s*(\d{1,4})(?:\.\d+)?\s*[\]】]/,
  ];
  for (const pattern of explicitPatterns) {
    const match = pattern.exec(name);
    if (!match) continue;
    const numeric = Number.parseInt(match[1], 10);
    if (!shouldIgnoreEpisodeNumber(numeric)) return match[1];
  }

  // 标题末尾的裸数字：`标题 10【无修】`、`标题 - 10 [1080P]`
  const rest = stripTrailingTags(
    name.replace(FIRST_BLOCK_PATTERN, "").trim()
  );
  const trailing = /(?:^|[\s\-_~—])(\d{1,4})(?:\.\d+)?\s*$/.exec(rest);
  if (trailing) {
    const numeric = Number.parseInt(trailing[1], 10);
    if (!shouldIgnoreEpisodeNumber(numeric)) return trailing[1];
  }

  return null;
}

function sameGroup(group: FileParseResult["groups"][number], raw: string): boolean {
  return group.raw === raw || group.result === raw;
}

/** 文件名里是否有明确的「单集」标记（用于区分单文件合集与误带合集标签的单集文件）。 */
function hasExplicitSingleEpisodeMarker(fileName: string): boolean {
  const name = stripExtension(fileName);
  const explicitPatterns = [
    /\bS\d{1,2}E(\d{1,4})\b/i,
    /第\s*(\d{1,4})\s*[话話集]/,
    /(?:^|[^a-z0-9])EP?\s*(\d{1,4})(?![a-z0-9])/i,
    /[\[【]\s*(\d{1,4})(?:\.\d+)?\s*[\]】]/,
  ];
  for (const pattern of explicitPatterns) {
    const match = pattern.exec(name);
    if (!match) continue;
    if (!shouldIgnoreEpisodeNumber(Number.parseInt(match[1], 10))) return true;
  }

  // 去掉首个方括号组、合集/全集字样和尾部标签后，再看末尾是否有裸集号（如 `标题 - 05 合集`）
  const stripped = stripTrailingTags(
    name.replace(FIRST_BLOCK_PATTERN, "").replace(COLLECTION_KEYWORD_PATTERN, " ").trim()
  );
  const trailing = /(?:^|[\s\-_~—])(\d{1,4})(?:\.\d+)?\s*$/.exec(stripped);
  if (trailing) {
    return !shouldIgnoreEpisodeNumber(Number.parseInt(trailing[1], 10));
  }
  return false;
}

/**
 * 判断单个文件名是否是「单文件合集/全集」。
 * - 含集数区间（如 `01-12 修正合集`）一律视为合集，避免把区间首尾数字误当单集号；
 * - 含合集/全集但没有明确单集标记，也视为合集；
 * - 含合集/全集但同时有明确单集标记且无区间时，按正常单集文件处理，避免误杀。
 */
export function isCollectionFileName(fileName: string): boolean {
  if (!COLLECTION_KEYWORD_PATTERN.test(fileName)) return false;
  if (EPISODE_RANGE_PATTERN.test(fileName)) return true;
  return !hasExplicitSingleEpisodeMarker(fileName);
}

export function isSpecialFileName(fileName: string): boolean {
  return SPECIAL_FILE_PATTERN.test(fileName) || isCollectionFileName(fileName);
}

function getDirectorySegments(name: string, relativePath: string): string[] {
  const segments = relativePath.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) return [];
  // 调用方传入的 relativePath 通常包含文件名；避免把文件名本身当成目录去匹配
  if (segments[segments.length - 1] === name) {
    return segments.slice(0, -1);
  }
  return segments;
}

/**
 * 共享的特典/非正片判定：目录只拦截真正的特典目录，文件名拦截特典标记与单文件合集。
 * 合集/全集子目录里的逐集正片（如 `[01-12 修正合集]/...S01E01...mp4`）不再被误杀。
 */
export function isSpecialFile(name: string, relativePath = ""): boolean {
  if (isSpecialFileName(name)) return true;
  return getDirectorySegments(name, relativePath).some((segment) =>
    SPECIAL_DIRECTORY_PATTERN.test(segment)
  );
}

export function parseRecentFileName(
  fileName: string
): FileParseResult | null {
  let parsed: FileParseResult;
  try {
    parsed = parseFileName(fileName) as FileParseResult;
  } catch {
    return null;
  }
  if (!parsed) return null;

  const result: FileParseResult = {
    ...parsed,
    groups: [...(parsed.groups ?? [])],
  };

  const firstBlock = FIRST_BLOCK_PATTERN.exec(fileName)?.[1]?.trim() ?? null;
  const firstBlockUsedAsTitle =
    firstBlock != null &&
    result.animeTitle === firstBlock &&
    !result.groups.some((group) => sameGroup(group, firstBlock));

  let removedSeasonMarker = false;
  if (firstBlock != null && SEASON_MONTH_PATTERN.test(firstBlock)) {
    result.groups = result.groups.filter((group) => !sameGroup(group, firstBlock));
    if (result.animeTitle === firstBlock) result.animeTitle = "";
    removedSeasonMarker = true;
  } else if (firstBlockUsedAsTitle) {
    result.groups.unshift({ result: firstBlock, raw: firstBlock, type: "group" });
  }

  if (firstBlockUsedAsTitle || removedSeasonMarker) {
    const title = extractTitle(fileName);
    if (title) result.animeTitle = title;
  } else if (result.animeTitle) {
    const cleaned = result.animeTitle.replace(EPISODE_MARKER_SUFFIX_PATTERN, "").trim();
    if (cleaned) result.animeTitle = cleaned;
  }

  if (isCollectionFileName(fileName)) {
    result.episode = undefined;
  } else if (MOVIE_PATTERN.test(fileName) && !EXPLICIT_EPISODE_PATTERN.test(fileName)) {
    result.episode = undefined;
  } else if (result.episode == null || result.episode === "") {
    const episode = extractEpisode(fileName);
    if (episode != null) result.episode = episode;
  }

  return result;
}
