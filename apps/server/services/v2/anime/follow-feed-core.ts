import {
  WATCH_DONE_RATIO,
  type FollowFeedAction,
  type FollowFeedAnimeItem,
  type FollowFeedCounts,
  type FollowFeedProgress,
  type FollowFeedState,
  type FollowFeedWeekday,
} from "@lavaanime/shared";
import { isSpecialFileName, parseRecentFileName } from "./recent-update-parse.js";
import { isVideoFileName, type SiteEpisodeEntry } from "./airing-schedule-core.js";
import { resolveEpisodeNumber, resolveFileEpisode } from "../../../common/tools/episode-normalize.js";

export interface FollowFeedHistoryRowInput {
  id?: number;
  fileName: string | null;
  episode: string | null;
  currentTime: number | null;
  totalTime: number | null;
  watchMethod: string | null;
  /** 最近一次观看上报时间（毫秒时间戳） */
  lastReportTime: number | null;
}

export interface CanonicalHistoryEpisode {
  episode: string;
  numeric: number;
}

function toPositiveNumericEpisode(episode: string | undefined): CanonicalHistoryEpisode | null {
  if (episode == null || episode === "") return null;
  const numeric = Number(episode);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return { episode, numeric };
}

/**
 * 把一条观看历史的集号换算到详情页的绝对集号空间。
 * 特典 / 非正片返回 null；优先用 fileName 解析，失败再回退原始 episode 字段。
 */
export function canonicalizeHistoryEpisode(
  row: Pick<FollowFeedHistoryRowInput, "fileName" | "episode">,
  info: { episodeStart: number | null; eps: number | null }
): CanonicalHistoryEpisode | null {
  if (row.fileName && isSpecialFileName(row.fileName)) return null;

  if (row.fileName) {
    const parsed = parseRecentFileName(row.fileName);
    if (parsed && isVideoFileName(row.fileName, parsed)) {
      const resolution = resolveFileEpisode(parsed.episode, "video", {
        episode_start: info.episodeStart,
        eps: info.eps,
      });
      const canonical = toPositiveNumericEpisode(resolution.episode);
      if (canonical) return canonical;
    }
  }

  if (row.episode != null && row.episode !== "") {
    const resolution = resolveEpisodeNumber(row.episode, info.episodeStart);
    const canonical = toPositiveNumericEpisode(resolution.episode);
    if (canonical) return canonical;
  }
  return null;
}

export interface WatchedEpisodeState {
  numeric: number;
  episode: string;
  finished: boolean;
  /** 是否有可用于计算进度的 currentTime / totalTime */
  measurable: boolean;
  currentTime: number;
  totalTime: number;
  ratio: number;
  lastReportTime: number;
}

export interface FollowFeedPartialProgress {
  episode: string;
  numeric: number;
  currentTime: number;
  totalTime: number;
  ratio: number;
  lastReportTime: number;
}

export interface AggregatedWatchProgress {
  watchedEpisode: string | null;
  highestWatchedNumeric: number;
  /** 集号最高且晚于最高已看完集的未看完断点 */
  partial: FollowFeedPartialProgress | null;
}

function pickLatestRow<T extends { lastReportTime: number | null; id?: number }>(
  rows: T[]
): T {
  let best = rows[0]!;
  for (let index = 1; index < rows.length; index++) {
    const candidate = rows[index]!;
    const bestTime = best.lastReportTime ?? 0;
    const candidateTime = candidate.lastReportTime ?? 0;
    if (candidateTime > bestTime) {
      best = candidate;
    } else if (candidateTime === bestTime && (candidate.id ?? 0) > (best.id ?? 0)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * 聚合一部番剧的观看历史：
 * - 同一集多条记录时，有进度行取最近一条，用 `ratio >= WATCH_DONE_RATIO` 判定是否看完；
 * - 外部播放器记录（无有效进度行）视为已看完；
 * - 0 < ratio < WATCH_DONE_RATIO 保留为待续播断点；
 * - 断点只从「高于最高已看完集」且出现在站内正片中的集里选，集号最大优先、并列取最近。
 */
export function aggregateAnimeProgress(
  rows: FollowFeedHistoryRowInput[],
  options: {
    episodeStart: number | null;
    eps: number | null;
    availableNumerics?: Set<number> | null;
  }
): AggregatedWatchProgress {
  const grouped = new Map<
    number,
    Array<FollowFeedHistoryRowInput & { canonicalEpisode: string }>
  >();

  for (const row of rows) {
    const canonical = canonicalizeHistoryEpisode(row, {
      episodeStart: options.episodeStart,
      eps: options.eps,
    });
    if (!canonical) continue;
    let list = grouped.get(canonical.numeric);
    if (!list) {
      list = [];
      grouped.set(canonical.numeric, list);
    }
    list.push({ ...row, canonicalEpisode: canonical.episode });
  }

  const states = new Map<number, WatchedEpisodeState>();
  for (const [numeric, list] of grouped) {
    const measured = list.filter(
      (row) =>
        typeof row.totalTime === "number" &&
        row.totalTime > 0 &&
        typeof row.currentTime === "number" &&
        row.currentTime >= 0
    );
    if (measured.length > 0) {
      const latest = pickLatestRow(measured);
      const totalTime = latest.totalTime as number;
      const currentTime = Math.min(Math.max(latest.currentTime as number, 0), totalTime);
      const ratio = Math.min(Math.max(currentTime / totalTime, 0), 1);
      const episode = list[0]!.canonicalEpisode;
      states.set(numeric, {
        numeric,
        episode,
        finished: ratio >= WATCH_DONE_RATIO,
        measurable: true,
        currentTime,
        totalTime,
        ratio,
        lastReportTime: latest.lastReportTime ?? 0,
      });
      continue;
    }

    // 外部播放器 / 无有效进度行：视为已看完
    const latest = pickLatestRow(list);
    states.set(numeric, {
      numeric,
      episode: list[0]!.canonicalEpisode,
      finished: true,
      measurable: false,
      currentTime: 0,
      totalTime: 0,
      ratio: 1,
      lastReportTime: latest.lastReportTime ?? 0,
    });
  }

  let highestWatchedNumeric = 0;
  let watchedEpisode: string | null = null;
  for (const state of states.values()) {
    if (!state.finished) continue;
    if (state.numeric > highestWatchedNumeric) {
      highestWatchedNumeric = state.numeric;
      watchedEpisode = state.episode;
    }
  }

  let partial: FollowFeedPartialProgress | null = null;
  const availableNumerics = options.availableNumerics ?? null;
  for (const state of states.values()) {
    if (!state.measurable || state.finished || state.ratio <= 0) continue;
    if (state.numeric <= highestWatchedNumeric) continue;
    if (availableNumerics && !availableNumerics.has(state.numeric)) continue;
    if (
      !partial ||
      state.numeric > partial.numeric ||
      (state.numeric === partial.numeric && state.lastReportTime > partial.lastReportTime)
    ) {
      partial = {
        episode: state.episode,
        numeric: state.numeric,
        currentTime: state.currentTime,
        totalTime: state.totalTime,
        ratio: state.ratio,
        lastReportTime: state.lastReportTime,
      };
    }
  }

  return { watchedEpisode, highestWatchedNumeric, partial };
}

export function sortSiteEpisodes(episodes: SiteEpisodeEntry[]): SiteEpisodeEntry[] {
  return [...episodes].sort((a, b) => a.numeric - b.numeric);
}

export function countUnwatchedEpisodes(
  episodes: SiteEpisodeEntry[],
  highestWatchedNumeric: number
): number {
  let count = 0;
  for (const episode of episodes) {
    if (episode.numeric > highestWatchedNumeric) count++;
  }
  return count;
}

export function findNextEpisode(
  episodes: SiteEpisodeEntry[],
  highestWatchedNumeric: number
): SiteEpisodeEntry | null {
  for (const episode of episodes) {
    if (episode.numeric > highestWatchedNumeric) return episode;
  }
  return null;
}

export interface BuildFollowFeedItemInput {
  animeId: number;
  title: string;
  poster: string | null;
  year: string;
  type: string;
  bgmid: number | null;
  episodes: SiteEpisodeEntry[];
  history: FollowFeedHistoryRowInput[];
  episodeStart: number | null;
  eps: number | null;
  airWeekday: FollowFeedWeekday | null;
  airTime: string | null;
  todayWeekday: FollowFeedWeekday;
  dayStartMs: number;
  dayEndMs: number;
}

/**
 * 把一部「在看」番剧的站内正片集、观看历史与放送信息合成首页卡片数据。
 * 状态优先级：续播断点 > 未看新集 > 今日待更新 > 暂无资源 > 已追平。
 */
export function buildFollowFeedItem(input: BuildFollowFeedItemInput): FollowFeedAnimeItem {
  const episodes = sortSiteEpisodes(input.episodes);
  const availableNumerics = new Set(episodes.map((episode) => episode.numeric));
  const latest = episodes.length > 0 ? episodes[episodes.length - 1]! : null;
  const aggregate = aggregateAnimeProgress(input.history, {
    episodeStart: input.episodeStart,
    eps: input.eps,
    availableNumerics,
  });

  const unwatchedCount = countUnwatchedEpisodes(episodes, aggregate.highestWatchedNumeric);
  const latestSeenAt = latest?.firstSeenAt ?? null;
  const updatedToday =
    latestSeenAt != null && latestSeenAt >= input.dayStartMs && latestSeenAt < input.dayEndMs;
  const todayPending = input.airWeekday === input.todayWeekday && !updatedToday;
  const latestEpisodeAt =
    latestSeenAt != null ? new Date(latestSeenAt).toISOString() : null;

  let state: FollowFeedState;
  let action: FollowFeedAction;
  let targetEpisode: string | null = null;
  let progress: FollowFeedProgress | null = null;

  if (aggregate.partial) {
    state = "continue";
    action = "resume";
    targetEpisode = aggregate.partial.episode;
    progress = {
      episode: aggregate.partial.episode,
      currentTime: aggregate.partial.currentTime,
      totalTime: aggregate.partial.totalTime,
      ratio: aggregate.partial.ratio,
    };
  } else if (unwatchedCount > 0) {
    const next = findNextEpisode(episodes, aggregate.highestWatchedNumeric);
    state = "new";
    action = next ? "play" : "detail";
    targetEpisode = next ? next.episode : null;
  } else if (todayPending) {
    state = "today";
    action = "detail";
  } else if (episodes.length === 0) {
    state = "empty";
    action = "detail";
  } else {
    state = "caughtUp";
    action = "detail";
  }

  return {
    animeId: input.animeId,
    title: input.title,
    poster: input.poster,
    year: input.year,
    type: input.type,
    bgmid: input.bgmid,
    followStatus: 1,
    latestEpisode: latest?.episode ?? null,
    latestEpisodeAt,
    updatedToday,
    episodesCount: episodes.length,
    watchedEpisode: aggregate.watchedEpisode,
    unwatchedCount,
    progress,
    state,
    targetEpisode,
    action,
    airWeekday: input.airWeekday,
    airTime: input.airTime,
    todayPending,
  };
}

const STATE_SORT_GROUP: Record<FollowFeedState, number> = {
  continue: 0,
  new: 0,
  today: 1,
  caughtUp: 2,
  empty: 3,
};

function isoTimeMs(value: string | null): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

function airTimeMinutes(value: string | null): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return Number.POSITIVE_INFINITY;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function compareFollowFeedItems(
  a: FollowFeedAnimeItem,
  b: FollowFeedAnimeItem
): number {
  const groupDiff = STATE_SORT_GROUP[a.state] - STATE_SORT_GROUP[b.state];
  if (groupDiff !== 0) return groupDiff;

  if (STATE_SORT_GROUP[a.state] === 1) {
    const timeDiff = airTimeMinutes(a.airTime) - airTimeMinutes(b.airTime);
    if (timeDiff !== 0) return timeDiff;
    return a.animeId - b.animeId;
  }

  if (STATE_SORT_GROUP[a.state] === 3) {
    return a.animeId - b.animeId;
  }

  const aTime = isoTimeMs(a.latestEpisodeAt);
  const bTime = isoTimeMs(b.latestEpisodeAt);
  if (aTime !== bTime) return bTime - aTime;
  return a.animeId - b.animeId;
}

export function sortFollowFeedItems(items: FollowFeedAnimeItem[]): FollowFeedAnimeItem[] {
  return [...items].sort(compareFollowFeedItems);
}

export function createEmptyFollowCounts(): FollowFeedCounts {
  return {
    continue: 0,
    new: 0,
    today: 0,
    caughtUp: 0,
    empty: 0,
    unread: 0,
    todayPending: 0,
  };
}

export function buildFollowFeedCounts(items: FollowFeedAnimeItem[]): FollowFeedCounts {
  const counts = createEmptyFollowCounts();
  for (const item of items) {
    counts[item.state]++;
    if (item.todayPending) counts.todayPending++;
  }
  counts.unread = counts.continue + counts.new;
  return counts;
}