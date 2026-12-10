import parseFileName from "anime-file-parser";
import type { FileParseResult } from "@lavaanime/shared";
import { parseDualEpisodeAbsolute } from "../../../common/tools/episode-normalize.js";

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
  /\s+(?:S\d{1,2}E\d{1,4}|EP?\s*\d{1,4})\s*$/i;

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

export interface RecentFileNameParse {
  result: FileParseResult;
  /** 集数已取文件里的绝对集号，不能再按 episode_start 上推。 */
  episodeIsAbsolute: boolean;
}

export function parseRecentFile(
  fileName: string
): RecentFileNameParse | null {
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

  if (MOVIE_PATTERN.test(fileName) && !EXPLICIT_EPISODE_PATTERN.test(fileName)) {
    result.episode = undefined;
  } else if (result.episode == null || result.episode === "") {
    const episode = extractEpisode(fileName);
    if (episode != null) result.episode = episode;
  }

  // `[05_53]` 会被 anime-file-parser 拼成 "5/53"，后者才是绝对集号。
  let episodeIsAbsolute = false;
  const dualAbsolute = parseDualEpisodeAbsolute(result.episode);
  if (dualAbsolute != null) {
    result.episode = dualAbsolute;
    episodeIsAbsolute = true;
  }

  return { result, episodeIsAbsolute };
}

export function parseRecentFileName(
  fileName: string
): FileParseResult | null {
  return parseRecentFile(fileName)?.result ?? null;
}
