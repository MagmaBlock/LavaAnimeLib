import type { FileParseResult, StructuredEpisode } from "@lavaanime/shared";

/**
 * anime-file-parser 会把 `[05_53]` 这类「本季集号_绝对集号」拼成 "5/53"。
 * A、B 按出现顺序排列，可能分别是本季集号或整部作品的绝对集号，
 * 需要结合 episode_start（本季第 1 集的绝对集号）判断，不能一律取后者。
 */
const DUAL_EPISODE_PATTERN = /^\s*(\d{1,4})\s*\/\s*(\d{1,4})\s*$/;

export interface EpisodeResolution {
  episode: string | undefined;
  /** 双编号的两个数无法对应到已知编号方式，episode 只是按单编号规则兜底。 */
  uncertain: boolean;
}

/**
 * 把文件名里的集数（含双编号）换算到详情页使用的绝对编号空间。
 *
 * 双编号 A/B：
 * - A == B：只有一种编号，按单编号规则处理；
 * - B == A + S - 1：A 是本季集号、B 是绝对集号，取 B；
 * - A == B + S - 1：B 是本季集号、A 是绝对集号，取 A；
 * - 都不满足：属于未知编号方式（例如把多季合起来编号），不猜，
 *   按单编号规则处理 A，并标记 uncertain。
 *
 * S 为 episode_start；null / <=1 / 非整数视为 1（无偏移）。S 未知时
 * A != B 的双编号无法判断，统一走「未知编号方式」分支。
 */
export function resolveEpisodeNumber(
  input: string | number | null | undefined,
  start: number | null | undefined
): EpisodeResolution {
  if (input == null || input === "") {
    return { episode: input == null ? undefined : input, uncertain: false };
  }

  const raw = typeof input === "number" ? String(input) : input;
  const dual = DUAL_EPISODE_PATTERN.exec(raw);
  if (!dual) {
    return { episode: normalizeEpisodeNumber(raw, start), uncertain: false };
  }

  const a = Number.parseInt(dual[1], 10);
  const b = Number.parseInt(dual[2], 10);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1) {
    return { episode: undefined, uncertain: true };
  }

  const s =
    start != null && Number.isInteger(start) && start > 1 ? start : 1;

  if (a === b) {
    return {
      episode: normalizeEpisodeNumber(String(a), start),
      uncertain: false,
    };
  }
  if (b === a + s - 1) {
    return { episode: String(b), uncertain: false };
  }
  if (a === b + s - 1) {
    return { episode: String(a), uncertain: false };
  }

  return {
    episode: normalizeEpisodeNumber(String(a), start),
    uncertain: true,
  };
}

/** 把集数解析结果写入 parseResult；不确定标记只在为 true 时出现。 */
export function withResolvedEpisode(
  result: FileParseResult,
  resolution: EpisodeResolution
): FileParseResult {
  return resolution.uncertain
    ? { ...result, episode: resolution.episode, episodeUncertain: true }
    : { ...result, episode: resolution.episode };
}

/**
 * 集数归一化纯函数: 把"季内编号"映射到"绝对编号空间"。
 *
 * 规则: 若 n < start, 视为按上一季续编, 输出 n + (start - 1); 否则原样保留。
 * 例如 start=13: 1->13, 12->24, 13->13。
 * start<=1 或 null/undefined 时无偏移, 原样返回。
 * 非数字 / 含非数字小数 / 其它无法解析的形态原样返回, 不做猜测。
 */
export function normalizeEpisodeNumber(
  input: string | number | null | undefined,
  start: number | null | undefined
): string | undefined {
  if (input == null) return undefined;

  const raw = typeof input === "number" ? String(input) : input;
  if (start == null || start <= 1) return raw;

  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw;

  const intPart = parseInt(match[1], 10);
  if (!Number.isFinite(intPart) || intPart < 1 || intPart >= start) {
    return raw;
  }

  const newInt = intPart + (start - 1);
  return match[2] != null ? `${newInt}.${match[2]}` : String(newInt);
}

/**
 * 反向投影：把绝对编号映射回季内编号，供弹弹play 季内集号匹配与带集号文件名使用。
 * 例如 episode_start=13 时，"13" -> "1"、"24" -> "12"；小数保留小数部分。
 * start<=1 或 null 时原样返回；非数字形态原样返回。
 */
export function denormalizeEpisodeNumber(
  episode: string | number | null | undefined,
  episodeStart: number | null | undefined
): string | undefined {
  if (episode == null) return undefined;
  const text = String(episode).trim();
  if (text === "") return text;
  if (episodeStart == null || episodeStart <= 1) return text;
  const match = /^(\d+)(\.\d+)?$/.exec(text);
  if (!match) return text;
  const intPart = parseInt(match[1], 10);
  if (!Number.isFinite(intPart) || intPart < episodeStart) return text;
  const newInt = intPart - (episodeStart - 1);
  return match[2] != null ? `${newInt}${match[2]}` : String(newInt);
}

/**
 * 把本篇剧集列表(type=0)的 sort 归一化到绝对编号空间, 用于前端展示与点击高亮对齐。
 * 非本篇 (SP/OP/ED) 不归一化, 保持 Bangumi 原 sort。
 */
export function normalizeStructuredEpisodes(
  episodes: StructuredEpisode[],
  start: number | null | undefined
): StructuredEpisode[] {
  if (!start || start <= 1) return episodes;
  return episodes.map((ep) =>
    ep.type === 0
      ? { ...ep, sort: normalizeAbsoluteNumber(ep.sort, start) }
      : ep
  );
}

/**
 * 数值版归一化, 用于 sort (数字)。返回数字。
 */
export function normalizeAbsoluteNumber(
  n: number,
  start: number | null | undefined
): number {
  if (start == null || start <= 1) return n;
  if (!Number.isFinite(n) || n < 1 || n >= start) return n;
  return n + (start - 1);
}

/**
 * 把文件名解析出的 episode (季内编号) 映射为绝对编号。
 * 同时处理剧场版 / OVA 单集情况: 若 Bangumi subject.eps == 1 且文件为视频但未解析到集数,
 * 直接分配到唯一的绝对号按钮 (padStart 后的 episode_start, 默认 "01")。
 *
 * 返回 episode 为 undefined 表示该文件不归属于任何集按钮 (由前端归入"无集数"桶)；
 * uncertain 表示双编号无法判断编号方式，episode 是按单编号规则的兜底值。
 *
 * @param rawEpisode parseResult.episode (string)
 * @param fileType parseResult.extensionName.type ("video" / "music" / ...)
 * @param info 该 anime 的 episode_start 与 subjects.eps
 */
export function resolveFileEpisode(
  rawEpisode: string | undefined,
  fileType: string | null | undefined,
  info: { episode_start: number | null; eps: number | null }
): EpisodeResolution {
  if (rawEpisode != null && rawEpisode !== "") {
    return resolveEpisodeNumber(rawEpisode, info.episode_start);
  }
  // 单集条目 (剧场版 / OVA): 无集数视频文件归并到唯一按钮
  if (info.eps === 1 && fileType === "video") {
    const start = info.episode_start ?? 1;
    return { episode: String(start).padStart(2, "0"), uncertain: false };
  }
  return { episode: undefined, uncertain: false };
}
