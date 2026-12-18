/**
 * 单集观看判定阈值：进度 >= 85% 视为本集已看完。
 * 首页「追番动态」与播放页断点续播共用，避免两处口径割裂。
 */
export const WATCH_DONE_RATIO = 0.85;

export const FOLLOW_FEED_TIMEZONE = "Asia/Shanghai" as const;

export type FollowFeedState = "continue" | "new" | "today" | "caughtUp" | "empty";

export type FollowFeedAction = "resume" | "play" | "detail" | "none";

export type FollowFeedWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface FollowFeedProgress {
  /** 绝对集号（经 episode_start 归一化） */
  episode: string;
  currentTime: number;
  totalTime: number;
  /** currentTime / totalTime，范围 0~1 */
  ratio: number;
}

export interface FollowFeedAnimeItem {
  animeId: number;
  title: string;
  poster: string | null;
  year: string;
  type: string;
  bgmid: number | null;
  followStatus: 0 | 1 | 2;
  /** 站内已入库正片最新一话（绝对集号） */
  latestEpisode: string | null;
  /** 最新一话最早入库时间（ISO），多字幕组取最早 */
  latestEpisodeAt: string | null;
  /** 最新一话是否在北京时间今天入库 */
  updatedToday: boolean;
  /** 站内去重后的正片集数 */
  episodesCount: number;
  /** 已看完的最高集（绝对集号），从未看过为 null */
  watchedEpisode: string | null;
  /** 站内正片中集号大于最高已看完集的集数 */
  unwatchedCount: number;
  /** 仅 state === "continue" 时带当前未看完断点 */
  progress: FollowFeedProgress | null;
  state: FollowFeedState;
  /** resume/play 的直跳集号（绝对集号），用于 ?episode= */
  targetEpisode: string | null;
  action: FollowFeedAction;
  /** 放送星期（北京时间，元数据优先，Bangumi 日历兜底） */
  airWeekday: FollowFeedWeekday | null;
  /** 放送时刻 HH:mm，仅本地元数据可推导时有值 */
  airTime: string | null;
  /** 今日放送但今日尚未入库最新一话 */
  todayPending: boolean;
}

export interface FollowFeedCounts {
  continue: number;
  new: number;
  today: number;
  caughtUp: number;
  empty: number;
  /** continue + new（追番动态 Tab 数字徽标） */
  unread: number;
  /** 所有 todayPending 条目数（今日新番 Tab 红点） */
  todayPending: number;
}

export interface FollowFeedData {
  authenticated: boolean;
  generatedAt: string;
  timezone: typeof FOLLOW_FEED_TIMEZONE;
  today: string;
  counts: FollowFeedCounts;
  /** 已按展示优先级排序：continue/new → today → caughtUp → empty */
  items: FollowFeedAnimeItem[];
}