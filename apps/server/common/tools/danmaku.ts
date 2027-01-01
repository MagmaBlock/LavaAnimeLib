import { getDanmakuSourceBonus } from "@lavaanime/shared";
import type { DanmakuMode } from "@lavaanime/shared";

export type { DanmakuMode };

/** 官方弹弹play 开放平台地址 */
export const DEFAULT_DANDANPLAY_BASE_URL = "https://api.dandanplay.net";

/** 弹幕评论条目转换结果（与 shared DanmakuComment 结构一致） */
export interface DanmakuCommentItem {
  /** 相对视频开头的出现时间（秒） */
  time: number;
  mode: DanmakuMode;
  /** #rrggbb */
  color: string;
  text: string;
}

/** 上游地址校验失败（直接面向用户的提示） */
export class DanmakuBaseUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DanmakuBaseUrlError";
  }
}

/**
 * 规范化后台填写的上游地址：
 * - 仅允许 http / https；
 * - 禁止 query / hash / userinfo；
 * - 自动去掉尾部斜杠，以及误粘贴的 /api/v2 后缀；
 * - 保留自建 danmu_api 的 /<TOKEN> 路径前缀（后续拼接口一律用 joinUpstreamUrl）。
 */
export function normalizeBaseUrl(raw: string): string {
  const input = typeof raw === "string" ? raw.trim() : "";
  if (!input) throw new DanmakuBaseUrlError("上游地址不能为空");
  if (input.length > 256) throw new DanmakuBaseUrlError("上游地址过长");

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new DanmakuBaseUrlError(
      "上游地址不合法：请填写 http:// 或 https:// 开头的完整地址",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new DanmakuBaseUrlError("上游地址仅支持 http / https 协议");
  }
  if (url.username || url.password) {
    throw new DanmakuBaseUrlError("上游地址不能包含用户名或密码");
  }
  if (url.search || input.includes("?")) {
    throw new DanmakuBaseUrlError("上游地址不能包含查询参数（?）");
  }
  if (url.hash || input.includes("#")) {
    throw new DanmakuBaseUrlError("上游地址不能包含锚点（#）");
  }

  let pathname = url.pathname.replace(/\/+$/, "");
  if (pathname === "" || pathname === "/") {
    pathname = "";
  }
  if (/\/api\/v2$/i.test(pathname)) {
    pathname = pathname.replace(/\/api\/v2$/i, "").replace(/\/+$/, "");
  }
  const segments = pathname.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new DanmakuBaseUrlError("上游地址路径不合法");
  }
  if (pathname && !pathname.startsWith("/")) pathname = `/${pathname}`;

  return `${url.origin}${pathname}`;
}

/** 宽松版本：用于读取历史脏数据时回退默认值，不抛错 */
export function tryNormalizeBaseUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim() === "") {
    return DEFAULT_DANDANPLAY_BASE_URL;
  }
  try {
    return normalizeBaseUrl(raw);
  } catch {
    return DEFAULT_DANDANPLAY_BASE_URL;
  }
}

/** 显式拼接上游 URL：保留 baseUrl 的 /<TOKEN> 路径前缀，禁止用 new URL("/api/v2/...", base) */
export function joinUpstreamUrl(baseUrl: string, path: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}

/** 是否官方弹弹play host（精确匹配 hostname） */
export function isOfficialDandanplayHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname.toLowerCase() === "api.dandanplay.net";
  } catch {
    return false;
  }
}

/**
 * 从弹弹play 的 bangumiUrl / onlineDatabases 中解析 Bangumi.tv 条目 ID。
 * 弹弹play 自身的 bangumiId 是内部 ID，不能与 bgm.tv subject ID 混用。
 */
export function parseBangumiSubjectId(
  url: string | null | undefined,
): number | null {
  if (!url) return null;
  const match = /(?:bangumi|bgm)\.tv\/subject\/(\d+)/i.exec(url);
  if (!match) return null;
  const id = parseInt(match[1], 10);
  return Number.isFinite(id) && id > 0 ? id : null;
}

/** 弹弹play 颜色为十进制整数（0xRRGGBB） */
export function parseDdpColor(raw: number): string {
  if (!Number.isFinite(raw) || raw < 0 || raw > 0xffffff) return "#ffffff";
  return `#${raw.toString(16).padStart(6, "0")}`;
}

/** 弹弹play 模式：1/2/3 滚动，6 逆向滚动，5 顶部，4 底部 */
export function convertDdpMode(mode: number): DanmakuMode {
  if (mode === 5) return 1;
  if (mode === 4) return 2;
  return 0;
}

/**
 * danmu_api 后处理追加在行尾的装饰后缀：
 * - 点赞/热门角标：`\u200a\ufe0f♡14`、`\u200a🔥312`、`\u200a🔥3.7k`（兼容普通空格）；
 * - 分钟合并次数：`\u200ax\u200a5`、` x 5`、` ×5`（仅限定于行尾）。
 */
const DANMAKU_REACTION_SUFFIX_RE =
  /[\s\u200a]+\ufe0f?(?:♡|🔥)\ufe0f?\d+(?:\.\d+)?k?$/i;
const DANMAKU_COUNT_SUFFIX_RE =
  /[\s\u200a]+[xX×](?:[\s\u200a])*\d+$/;

/**
 * 确定性剥离 danmu_api 追加在文本末尾的点赞/热门角标与重复计数后缀。
 * 仅锚定行尾且要求前导分隔符，正文中的 `♡`、`🔥`、`x`（如 `我♡芙莉莲`、
 * `Hunter x Hunter`、`1+1=2`）保持原样；循环剥离以兼容 `x 5 ️♡33` 叠放。
 */
export function stripDanmakuDecorations(text: string): string {
  if (typeof text !== "string") return "";
  let current = text;
  let previous = "";
  while (current !== previous) {
    previous = current;
    current = current
      .replace(DANMAKU_REACTION_SUFFIX_RE, "")
      .replace(DANMAKU_COUNT_SUFFIX_RE, "");
  }
  return current;
}

/** 解析 "时间,模式,颜色,用户ID"，非法条目返回 null */
export function parseDdpComment(comment: {
  p?: string;
  m?: string;
}): DanmakuCommentItem | null {
  const rawText = comment?.m;
  if (typeof rawText !== "string") return null;
  const text = stripDanmakuDecorations(rawText);
  if (text.trim() === "") return null;

  const parts = String(comment.p ?? "").split(",");
  if (parts.length < 3 || parts[0].trim() === "") return null;
  const time = Number(parts[0]);
  if (!Number.isFinite(time) || time < 0) return null;

  return {
    time,
    mode: convertDdpMode(Number(parts[1])),
    color: parseDdpColor(Number(parts[2])),
    text,
  };
}

/** 转换为前端渲染格式并按时间升序（上游不保证顺序） */
export function convertDdpComments(
  comments: Array<{ p?: string; m?: string }> | null | undefined,
): DanmakuCommentItem[] {
  if (!Array.isArray(comments)) return [];
  const result: DanmakuCommentItem[] = [];
  for (const comment of comments) {
    const item = parseDdpComment(comment);
    if (item) result.push(item);
  }
  return result.sort((a, b) => a.time - b.time);
}

export interface ParsedDanmuApiTitle {
  title: string;
  year: number | null;
  source: string | null;
  typeDescription: string | null;
}

/**
 * 解析自建 danmu_api 的标题格式：`标题 (年份)【类型】from 来源`
 * 例：`测试番剧A (2024)【动漫】from bahamut` -> { title: "测试番剧A", year: 2024, source: "bahamut", typeDescription: "动漫" }
 * 兼容 `(N/A)`、缺失来源、缺失类型等不完整后缀；无后缀标题原样保留。
 */
export function parseDanmuApiAnimeTitle(
  raw: string | null | undefined,
): ParsedDanmuApiTitle {
  const original = typeof raw === "string" ? raw.trim() : "";
  if (!original) {
    return { title: "", year: null, source: null, typeDescription: null };
  }

  let rest = original;
  let source: string | null = null;
  let typeDescription: string | null = null;
  let year: number | null = null;

  const sourceMatch = /(?<=[\s】\)）])from\s+([A-Za-z0-9_.-]+)\s*$/i.exec(rest);
  if (sourceMatch) {
    source = sourceMatch[1].trim() || null;
    rest = rest.slice(0, sourceMatch.index).trim();
  }

  const typeMatch = /\s*【([^】]*)】\s*$/.exec(rest);
  if (typeMatch) {
    const typeText = typeMatch[1].trim();
    typeDescription = typeText || null;
    rest = rest.slice(0, typeMatch.index).trim();
  }

  const yearMatch = /\s*[（(]\s*(\d{4}|N\/A)\s*[)）]\s*$/i.exec(rest);
  if (yearMatch) {
    if (/^\d{4}$/.test(yearMatch[1])) {
      year = parseInt(yearMatch[1], 10);
    }
    rest = rest.slice(0, yearMatch.index).trim();
  }

  return {
    title: rest || original,
    year,
    source,
    typeDescription,
  };
}

/** 去掉发布组方括号技术标签（如 [BDRip]/[NSFW]/[1080p]），不误伤标题正文 */
export function cleanTitleForSearch(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  const releaseTag =
    /[\[［][^\]］]*(?:BDRip|BluRay|WEBRip|WebRip|NSFW|RAW|1080p?|720p?|2160p?|HEVC|AVC|x26[45]|简中|繁中|简繁|内封|内嵌|字幕|Subs?|ASS|MP4)[^\]］]*[\]］]/gi;
  return raw
    .replace(releaseTag, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 标题归一化：NFKC + 小写 + 去除所有空白/标点/符号，仅保留文字与数字用于比对 */
export function normalizeTitleForScore(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** 标题相似度（0~1）：对归一化标题做字符二元组 Dice 系数，避免中文无空格导致 token 失效 */
export function tokenSetSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const left = normalizeTitleForScore(a);
  const right = normalizeTitleForScore(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const grams = (text: string) => {
    if (text.length <= 1) return new Set([text]);
    const set = new Set<string>();
    for (let i = 0; i < text.length - 1; i++) {
      set.add(text.slice(i, i + 2));
    }
    return set;
  };
  const leftSet = grams(left);
  const rightSet = grams(right);
  let intersection = 0;
  for (const gram of leftSet) {
    if (rightSet.has(gram)) intersection++;
  }
  return (2 * intersection) / (leftSet.size + rightSet.size);
}

/**
 * 从剧集标题提取集号字符串（保留小数）：
 * 支持 "第3话" / "第 12 集" / "S01E03" / "EP3" / "E03"，兜底取首个独立数字。
 */
export function extractEpisodeNumberFromTitle(
  title: string | null | undefined,
): string | null {
  if (typeof title !== "string" || !title.trim()) return null;
  const patterns: RegExp[] = [
    /第\s*(\d+(?:\.\d+)?)\s*[话話集回期]/,
    /\bS\d+\s*E(\d+(?:\.\d+)?)\b/i,
    /\bEP?\s*(\d+(?:\.\d+)?)\b/i,
    /(?:^|[\s\[(（])#?(\d+(?:\.\d+)?)(?=$|[\s\])）话集回])/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(title);
    if (match?.[1]) return match[1];
  }
  return null;
}

const CHINESE_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/** 解析阿拉伯数字或常见中文数字（如 十 / 十一 / 二十 / 二十三）。 */
function parseSeasonNumber(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    const value = parseInt(text, 10);
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  let total = 0;
  let current = 0;
  for (const char of text) {
    if (char === "十") {
      current = (current || 1) * 10;
      total += current;
      current = 0;
    } else if (char === "百") {
      current = (current || 1) * 100;
      total += current;
      current = 0;
    } else if (char in CHINESE_DIGITS) {
      const digit = CHINESE_DIGITS[char];
      current = current === 0 ? digit : current * 10 + digit;
    } else {
      return null;
    }
  }
  const value = total + current;
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * 从番剧标题提取季号：
 * 支持 "第二季"（中文数字或阿拉伯数字）、"第 2 季"、"第3期"、"第3部"、
 * "Season 2"、"S2"、"Part 2"。未找到返回 null。
 */
export function parseSeasonFromTitle(
  title: string | null | undefined,
): number | null {
  if (typeof title !== "string" || !title.trim()) return null;
  const patterns: RegExp[] = [
    /第\s*(\d+|[零〇一二两三四五六七八九十百]+)\s*[季期部]/,
    /\bSeason\s*(\d+)\b/i,
    /\bS(\d{1,2})\b/i,
    /\bPart\s*(\d+)\b/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(title);
    if (!match?.[1]) continue;
    const season = parseSeasonNumber(match[1]);
    if (season != null && Number.isInteger(season) && season > 0) return season;
  }
  return null;
}

export interface DanmakuScoreContext {
  /** 标题候选，主标题在前 */
  titles: string[];
  year?: number | null;
  bgmID?: number | null;
  /** 当前季内集号（用于集数覆盖度加分） */
  episodeInSeason?: number | null;
}

export interface DanmakuScoreSubject {
  title: string;
  aliases?: string[];
  year?: number | null;
  source?: string | null;
  episodeCount?: number | null;
  bgmSubjectId?: number | null;
}

/** 打分阈值：低于该分数视为不匹配合适候选 */
export const DANMAKU_SCORE_THRESHOLD = 35;

/**
 * 候选番剧综合打分：
 * - 标题精确匹配 +60 / 包含 +30 / 字符二元组相似度最高 +25；
 * - 年份相同 +20，相差 1 年 +5，相差 >1 年 -15；
 * - 集数覆盖当前集 +5；
 * - 动漫常用弹幕平台加权（bilibili > bahamut > dandan > 主流综合视频平台 > migu > 360）；
 * - Bangumi 条目 ID 完全一致 +1000，明确不一致 -200。
 */
export function scoreAnimeCandidate(
  candidate: DanmakuScoreSubject,
  context: DanmakuScoreContext,
): number {
  const candidateTitles = [candidate.title, ...(candidate.aliases ?? [])]
    .map((value) => normalizeTitleForScore(value))
    .filter(Boolean);
  let bestTitleScore = 0;
  let maxSimilarity = 0;

  for (const rawContext of context.titles) {
    const contextTitle = normalizeTitleForScore(rawContext);
    if (!contextTitle) continue;
    for (const candidateTitle of candidateTitles) {
      if (candidateTitle === contextTitle) {
        bestTitleScore = Math.max(bestTitleScore, 60);
        maxSimilarity = 1;
      } else if (
        candidateTitle.length >= 2 &&
        contextTitle.length >= 2 &&
        (candidateTitle.includes(contextTitle) ||
          contextTitle.includes(candidateTitle))
      ) {
        bestTitleScore = Math.max(bestTitleScore, 30);
      }
      maxSimilarity = Math.max(
        maxSimilarity,
        tokenSetSimilarity(candidateTitle, contextTitle),
      );
    }
  }
  if (bestTitleScore === 0 && maxSimilarity > 0) {
    bestTitleScore = Math.round(25 * maxSimilarity);
  }

  let score = bestTitleScore;

  const candidateYear = candidate.year ?? null;
  const contextYear = context.year ?? null;
  if (candidateYear != null && contextYear != null) {
    const diff = Math.abs(candidateYear - contextYear);
    if (diff === 0) score += 20;
    else if (diff === 1) score += 5;
    else score -= 15;
  }

  if (
    context.episodeInSeason != null &&
    candidate.episodeCount != null &&
    candidate.episodeCount >= context.episodeInSeason
  ) {
    score += 5;
  }

  score += getDanmakuSourceBonus(candidate.source);

  if (context.bgmID != null && candidate.bgmSubjectId != null) {
    score += candidate.bgmSubjectId === context.bgmID ? 1000 : -200;
  }

  return score;
}
