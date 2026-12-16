import type {
  AiringScheduleData,
  AiringScheduleDay,
  AiringScheduleItem,
  AiringWeekday,
} from "@lavaanime/shared";

export const WEEKDAY_LABELS: Record<AiringWeekday, string> = {
  1: "周一",
  2: "周二",
  3: "周三",
  4: "周四",
  5: "周五",
  6: "周六",
  7: "周日",
};

export const WEEKDAY_ORDER: AiringWeekday[] = [1, 2, 3, 4, 5, 6, 7];

export function weekdayLabel(weekday: number): string {
  return WEEKDAY_LABELS[weekday as AiringWeekday] ?? "";
}

/** 默认定位到服务端（北京时间）标记的「今天」，找不到时退回到周一。 */
export function getDefaultWeekday(
  data: Pick<AiringScheduleData, "days" | "today"> | null | undefined
): AiringWeekday {
  if (!data) return 1;
  const todayDay =
    data.days.find((day) => day.isToday) ??
    data.days.find((day) => day.date === data.today);
  if (todayDay && todayDay.weekday >= 1 && todayDay.weekday <= 7) {
    return todayDay.weekday;
  }
  return 1;
}

export function getDayByWeekday(
  days: AiringScheduleDay[],
  weekday: AiringWeekday | "unscheduled"
): AiringScheduleDay | null {
  if (weekday === "unscheduled") return null;
  return days.find((day) => day.weekday === weekday) ?? null;
}

export interface ScheduleFilterOptions {
  showUnlisted?: boolean;
  onlyFollowed?: boolean;
}

export function filterScheduleItems(
  items: AiringScheduleItem[],
  options: ScheduleFilterOptions = {}
): AiringScheduleItem[] {
  const showUnlisted = options.showUnlisted !== false;
  const onlyFollowed = options.onlyFollowed === true;
  return items.filter((item) => {
    if (!showUnlisted && !item.inSite) return false;
    if (onlyFollowed && !item.isFollowed) return false;
    return true;
  });
}

function airTimeMinutes(item: AiringScheduleItem): number {
  if (!item.airTime) return Number.POSITIVE_INFINITY;
  const match = /^(\d{1,2}):(\d{2})$/.exec(item.airTime);
  if (!match) return Number.POSITIVE_INFINITY;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function compareScheduleItems(a: AiringScheduleItem, b: AiringScheduleItem): number {
  if (a.updatedToday !== b.updatedToday) return a.updatedToday ? -1 : 1;
  if (a.inSite !== b.inSite) return a.inSite ? -1 : 1;

  const timeA = airTimeMinutes(a);
  const timeB = airTimeMinutes(b);
  if (timeA !== timeB) return timeA < timeB ? -1 : 1;

  const ratingA = a.ratingScore ?? -1;
  const ratingB = b.ratingScore ?? -1;
  if (ratingA !== ratingB) return ratingB - ratingA;

  const byName = a.name.localeCompare(b.name, "zh-CN");
  if (byName !== 0) return byName;

  return (a.animeId ?? a.bgmid ?? 0) - (b.animeId ?? b.bgmid ?? 0);
}

export function sortScheduleItems(items: AiringScheduleItem[]): AiringScheduleItem[] {
  return [...items].sort(compareScheduleItems);
}

export function formatEpisodeLabel(episode: string | null | undefined): string | null {
  if (episode == null) return null;
  const trimmed = String(episode).trim();
  if (!trimmed) return null;
  return `第 ${trimmed} 话`;
}

export function formatRating(score: number | null | undefined): string | null {
  if (typeof score !== "number" || !Number.isFinite(score) || score <= 0) return null;
  return score.toFixed(1);
}

export function buildBangumiUrl(bgmid: number | null | undefined): string | null {
  if (typeof bgmid !== "number" || !Number.isInteger(bgmid) || bgmid <= 0) return null;
  return `https://bgm.tv/subject/${bgmid}`;
}

export function formatDateLabel(date: string | null | undefined): string {
  if (!date) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  return `${Number(match[2])}月${Number(match[3])}日`;
}
