import type {
  AiringScheduleData,
  AiringScheduleItem,
  FollowFeedAnimeItem,
  FollowFeedData,
} from "@lavaanime/shared";

export type HomeFeedTab = "follow" | "recent" | "today";

export const HOME_FEED_TABS: ReadonlyArray<{ key: HomeFeedTab; label: string }> = [
  { key: "follow", label: "追番动态" },
  { key: "recent", label: "全站近期更新" },
  { key: "today", label: "今日新番" },
];

export const HOME_FEED_TAB_STORAGE_KEY = "home:feed:tab";

export function isHomeFeedTab(value: unknown): value is HomeFeedTab {
  return value === "follow" || value === "recent" || value === "today";
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function getStoredHomeFeedTab(storage?: StorageLike | null): HomeFeedTab | null {
  try {
    const raw = resolveStorage(storage)?.getItem(HOME_FEED_TAB_STORAGE_KEY);
    return isHomeFeedTab(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function setStoredHomeFeedTab(
  tab: HomeFeedTab,
  storage?: StorageLike | null
): void {
  try {
    resolveStorage(storage)?.setItem(HOME_FEED_TAB_STORAGE_KEY, tab);
  } catch {
    // sessionStorage 不可用（隐私模式/配额）时静默降级为不记忆
  }
}

export interface DefaultHomeFeedTabInput {
  hasToken: boolean;
  authenticated: boolean;
  counts?: Pick<FollowFeedData["counts"], "unread" | "todayPending"> | null;
}

/**
 * 智能分流默认视图：
 * - 未登录 / 已登录但零在看 / 全部追平（unread=0 且 todayPending=0）→ 全站近期更新
 * - 已登录且 unread>0 或 todayPending>0 → 追番动态
 */
export function resolveDefaultHomeFeedTab(input: DefaultHomeFeedTabInput): HomeFeedTab {
  if (!input.hasToken || !input.authenticated || !input.counts) return "recent";
  return input.counts.unread > 0 || input.counts.todayPending > 0 ? "follow" : "recent";
}

/**
 * 初始 Tab：用户本次会话手动选择过则优先恢复，否则走智能分流默认值。
 */
export function resolveInitialHomeFeedTab(
  input: DefaultHomeFeedTabInput & { storedTab?: HomeFeedTab | null }
): HomeFeedTab {
  if (isHomeFeedTab(input.storedTab)) return input.storedTab;
  return resolveDefaultHomeFeedTab(input);
}

export const FOLLOW_FEED_BREAKPOINT_WIDTHS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
} as const;

export type HomeFeedBreakpoint = "base" | "sm" | "md" | "lg" | "xl" | "2xl";

export interface HomeFeedLayout {
  breakpoint: HomeFeedBreakpoint;
  /** 与组件里的 Tailwind grid-cols 断点严格一致 */
  columns: number;
  rows: number;
  /** 默认展示条数 = columns * rows（横滑时 0 表示不截断） */
  limit: number;
  horizontal: boolean;
}

/**
 * 追番动态响应式列数 × 默认行数矩阵（结合统一 default 容器流体内容宽与 lg:pl-[84px]）：
 *
 * 视口        内容宽约                  列 × 行 = 默认条数
 * <768        V − 32（375 下 343）      1 × 3 = 3（<640）
 * 640–767     V − 32（608–735）         2 × 2 = 4（≥640）
 * 768–1023    V − 48（720–975）         2 × 3 = 6
 * 1024–1279   V − 148（876–1131）       3 × 2 = 6
 * 1280–1535   1132–1280（封顶 1280）    3 × 3 = 9
 * ≥1536       1280（封顶）              4 × 2 = 8
 *
 * 模板必须使用 `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4`
 * （md 继承 sm 的 2 列，xl 继承 lg 的 3 列），确保每个断点最后一行不留孤卡。
 */
export function getFollowFeedLayout(viewportWidth: number): HomeFeedLayout {
  const width = Number.isFinite(viewportWidth) ? viewportWidth : 0;
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS["2xl"]) {
    return { breakpoint: "2xl", columns: 4, rows: 2, limit: 8, horizontal: false };
  }
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.xl) {
    return { breakpoint: "xl", columns: 3, rows: 3, limit: 9, horizontal: false };
  }
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.lg) {
    return { breakpoint: "lg", columns: 3, rows: 2, limit: 6, horizontal: false };
  }
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.md) {
    return { breakpoint: "md", columns: 2, rows: 3, limit: 6, horizontal: false };
  }
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.sm) {
    return { breakpoint: "sm", columns: 2, rows: 2, limit: 4, horizontal: false };
  }
  return { breakpoint: "base", columns: 1, rows: 3, limit: 3, horizontal: false };
}

/**
 * 今日新番响应式列数 × 2 行矩阵：
 * - <640：横向滑动，不截断
 * - sm (640–767)：3 列 × 2 行 = 6
 * - md/lg (768–1279)：4 列 × 2 行 = 8
 * - xl/2xl (≥1280)：5 列 × 2 行 = 10
 *
 * 模板必须使用 `grid-cols-3 md:grid-cols-4 xl:grid-cols-5`（仅在 ≥sm 渲染网格）。
 */
export function getTodayScheduleLayout(viewportWidth: number): HomeFeedLayout {
  const width = Number.isFinite(viewportWidth) ? viewportWidth : 0;
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.xl) {
    return { breakpoint: width >= FOLLOW_FEED_BREAKPOINT_WIDTHS["2xl"] ? "2xl" : "xl", columns: 5, rows: 2, limit: 10, horizontal: false };
  }
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.md) {
    return { breakpoint: width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.lg ? "lg" : "md", columns: 4, rows: 2, limit: 8, horizontal: false };
  }
  if (width >= FOLLOW_FEED_BREAKPOINT_WIDTHS.sm) {
    return { breakpoint: "sm", columns: 3, rows: 2, limit: 6, horizontal: false };
  }
  return { breakpoint: "base", columns: 1, rows: 0, limit: 0, horizontal: true };
}

export function resolveViewportWidth(
  width: number | null | undefined,
  fallback = 1280
): number {
  if (typeof width === "number" && Number.isFinite(width) && width > 0) return width;
  if (typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return fallback;
}

export interface FollowFeedBuckets {
  /** 有更新 / 续播断点 / 今日待更新（默认展示区） */
  primary: FollowFeedAnimeItem[];
  caughtUp: FollowFeedAnimeItem[];
  empty: FollowFeedAnimeItem[];
}

export function bucketFollowFeedItems(items: FollowFeedAnimeItem[]): FollowFeedBuckets {
  const primary: FollowFeedAnimeItem[] = [];
  const caughtUp: FollowFeedAnimeItem[] = [];
  const empty: FollowFeedAnimeItem[] = [];
  for (const item of items) {
    if (item.state === "continue" || item.state === "new" || item.state === "today") {
      primary.push(item);
    } else if (item.state === "caughtUp") {
      caughtUp.push(item);
    } else {
      empty.push(item);
    }
  }
  return { primary, caughtUp, empty };
}

export function getVisibleFollowItems(
  buckets: FollowFeedBuckets,
  options: { limit: number; showAll: boolean }
): FollowFeedAnimeItem[] {
  if (options.showAll) return buckets.primary;
  const limit = Number.isFinite(options.limit) ? Math.max(0, Math.floor(options.limit)) : 0;
  return buckets.primary.slice(0, limit);
}

export interface FollowFoldSummary {
  hiddenPrimary: FollowFeedAnimeItem[];
  hiddenUnreadCount: number;
  hiddenTodayCount: number;
  caughtUpCount: number;
  emptyCount: number;
  hasFold: boolean;
  label: string;
}

/**
 * 底部折叠条：收纳超出默认条数的剩余动态 + 已追平 / 暂无资源清单。
 * 文案直接使用大白话，例如「还有 2 部有新动态 · 已追平 3 部」。
 */
export function buildFollowFoldSummary(
  buckets: FollowFeedBuckets,
  visibleCount: number
): FollowFoldSummary {
  const hiddenPrimary = buckets.primary.slice(Math.max(0, visibleCount));
  let hiddenUnreadCount = 0;
  let hiddenTodayCount = 0;
  for (const item of hiddenPrimary) {
    if (item.state === "continue" || item.state === "new") hiddenUnreadCount++;
    else if (item.state === "today") hiddenTodayCount++;
  }
  const caughtUpCount = buckets.caughtUp.length;
  const emptyCount = buckets.empty.length;
  const parts: string[] = [];
  if (hiddenUnreadCount > 0) parts.push(`还有 ${hiddenUnreadCount} 部有新动态`);
  if (hiddenTodayCount > 0) parts.push(`${hiddenTodayCount} 部今日待更新`);
  if (caughtUpCount > 0) parts.push(`已追平 ${caughtUpCount} 部`);
  if (emptyCount > 0) parts.push(`暂无资源 ${emptyCount} 部`);
  return {
    hiddenPrimary,
    hiddenUnreadCount,
    hiddenTodayCount,
    caughtUpCount,
    emptyCount,
    hasFold: parts.length > 0,
    label: parts.join(" · "),
  };
}

/** 追番动态顶部控制区的简短摘要。 */
export function formatFollowHeaderSummary(data: FollowFeedData | null | undefined): string {
  if (!data?.authenticated) return "";
  const { unread, todayPending } = data.counts;
  if (unread === 0 && todayPending === 0) {
    return data.items.length > 0 ? "已全部追平" : "还没有追番";
  }
  const parts: string[] = [];
  if (unread > 0) parts.push(`待看 ${unread} 部`);
  if (todayPending > 0) parts.push(`今日待播 ${todayPending} 部`);
  return parts.join(" · ");
}

/** 全部追平 / 暂无资源时的紧凑一行提示文案。 */
export function buildFollowStatusLine(buckets: FollowFeedBuckets): string | null {
  if (buckets.primary.length > 0) return null;
  if (buckets.caughtUp.length > 0) return `追的 ${buckets.caughtUp.length} 部都追平啦`;
  if (buckets.empty.length > 0) return `追的 ${buckets.empty.length} 部站内暂无正片资源`;
  return null;
}

/** 进度百分比：限定在 1–84，与 85% 看完阈值严格衔接。 */
export function formatWatchPercent(ratio: number): number {
  if (!Number.isFinite(ratio)) return 1;
  return Math.max(1, Math.min(84, Math.round(ratio * 100)));
}

export interface FollowItemView {
  metaText: string;
  badgeText: string;
  badgeTone: "blue" | "amber" | "gray";
  percent: number | null;
  ctaText: string;
  ctaTone: "primary" | "secondary";
  to: { animeId: number; episode: string | null };
  showPlayIcon: boolean;
}

export function buildFollowItemView(item: FollowFeedAnimeItem): FollowItemView {
  const latestText = (prefix: string) =>
    item.latestEpisode ? `${prefix}第 ${item.latestEpisode} 话` : "站内暂无正片";
  const baseTo = {
    animeId: item.animeId,
    episode:
      item.state === "continue" || item.state === "new" ? item.targetEpisode : null,
  };

  if (item.state === "continue") {
    const percent = item.progress ? formatWatchPercent(item.progress.ratio) : null;
    const episode = item.progress?.episode ?? item.targetEpisode;
    return {
      metaText: latestText("更新至"),
      badgeText: `${item.unwatchedCount} 话未看`,
      badgeTone: "blue",
      percent,
      ctaText: episode ? `继续看第 ${episode} 话` : "继续观看",
      ctaTone: "primary",
      to: baseTo,
      showPlayIcon: true,
    };
  }

  if (item.state === "new") {
    const target = item.targetEpisode;
    const neverWatched = item.watchedEpisode == null;
    return {
      metaText: latestText("更新至"),
      badgeText: neverWatched
        ? `共 ${item.unwatchedCount} 话未看`
        : `${item.unwatchedCount} 话未看`,
      badgeTone: "blue",
      percent: null,
      ctaText: target
        ? neverWatched
          ? `从第 ${target} 话开始看`
          : `看第 ${target} 话`
        : "查看详情",
      ctaTone: target ? "primary" : "secondary",
      to: baseTo,
      showPlayIcon: Boolean(target),
    };
  }

  if (item.state === "today") {
    return {
      metaText: latestText("更新至"),
      badgeText: item.airTime ? `今日 ${item.airTime} 放送` : "今日放送",
      badgeTone: "amber",
      percent: null,
      ctaText: "查看详情",
      ctaTone: "secondary",
      to: baseTo,
      showPlayIcon: false,
    };
  }

  if (item.state === "caughtUp") {
    return {
      metaText: latestText("已更至"),
      badgeText: "已追平",
      badgeTone: "gray",
      percent: null,
      ctaText: "查看详情",
      ctaTone: "secondary",
      to: baseTo,
      showPlayIcon: false,
    };
  }

  return {
    metaText: "站内暂无正片",
    badgeText: "暂无资源",
    badgeTone: "gray",
    percent: null,
    ctaText: "查看详情",
    ctaTone: "secondary",
    to: baseTo,
    showPlayIcon: false,
  };
}

export function getTodaySiteItems(
  data: Pick<AiringScheduleData, "days" | "today"> | null | undefined
): AiringScheduleItem[] {
  if (!data) return [];
  const day =
    data.days.find((item) => item.isToday) ??
    data.days.find((item) => item.date === data.today);
  return (day?.items ?? []).filter((item) => item.inSite);
}

export function getTodayVisibleItems(
  items: AiringScheduleItem[],
  layout: HomeFeedLayout,
  showAll: boolean
): AiringScheduleItem[] {
  if (layout.horizontal || showAll) return items;
  return items.slice(0, Math.max(0, layout.limit));
}

export function buildTodayFoldLabel(
  total: number,
  layout: HomeFeedLayout
): string | null {
  if (layout.horizontal || total <= layout.limit) return null;
  return `展开全部今日 ${total} 部`;
}

export function formatTodayHeaderSummary(
  data: Pick<AiringScheduleData, "days" | "today"> | null | undefined
): string {
  if (!data) return "";
  const count = getTodaySiteItems(data).length;
  return count > 0 ? `今日站内 ${count} 部可看` : "今日暂无站内更新";
}