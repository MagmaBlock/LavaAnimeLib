import type {
  AdminVoteOption,
  VoteGuideLink,
  VotePollStatus,
} from "@lavaanime/shared";
import {
  buildSeasonVoteTitle,
  normalizeSeasonMonth,
  seasonNameOfMonth,
} from "@lavaanime/shared";

export interface AdminVoteSavePayload {
  id?: number;
  title: string;
  seasonYear: number;
  seasonMonth: number;
  description?: string;
  guideLinks?: VoteGuideLink[];
  maxVotes?: number;
  plannedCount?: number | null;
  startTime: string;
  endTime: string;
  status?: VotePollStatus;
  showOnHome?: boolean;
  showOnIndex?: boolean;
  showLiveVotes?: boolean;
  cloneFromPollId?: number;
}

export interface VoteFormInitial {
  id?: number;
  cloneFromPollId?: number;
  title?: string;
  seasonYear?: number;
  seasonMonth?: number;
  description?: string;
  guideLinks?: VoteGuideLink[];
  maxVotes?: number;
  plannedCount?: number | null;
  startTime?: string;
  endTime?: string;
  status?: VotePollStatus;
  showOnHome?: boolean;
  showOnIndex?: boolean;
  showLiveVotes?: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function toDateTimeLocalValue(
  value: string | number | Date | null | undefined
): string {
  if (value === null || value === undefined || value === "") return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate()
  )}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function fromDateTimeLocalValue(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

export function formatVoteDateTime(
  value: string | number | Date | null | undefined
): string {
  if (value === null || value === undefined || value === "") return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate()
  )} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function nextSeasonAfter(
  year: number,
  month: number
): { year: number; month: number } {
  const normalized = normalizeSeasonMonth(month);
  let nextMonth = normalized + 3;
  let nextYear = year;
  if (nextMonth > 12) {
    nextYear += 1;
    nextMonth -= 12;
  }
  return { year: nextYear, month: nextMonth };
}

/**
 * 新建投票时预填的赛季：若已有最近一期，则顺延到它的下一季；
 * 否则取当前日期所在季度；不会早于当前季度。
 */
export function suggestNextSeasonVote(
  latest?: { seasonYear: number; seasonMonth: number } | null,
  now: Date = new Date()
): { year: number; month: number } {
  const currentYear = now.getFullYear();
  const currentMonth = normalizeSeasonMonth(now.getMonth() + 1);
  const currentOrdinal = currentYear * 12 + currentMonth;
  if (!latest) return { year: currentYear, month: currentMonth };
  const next = nextSeasonAfter(latest.seasonYear, latest.seasonMonth);
  const nextOrdinal = next.year * 12 + next.month;
  if (nextOrdinal < currentOrdinal) {
    return { year: currentYear, month: currentMonth };
  }
  return next;
}

export function buildDefaultVoteTitle(year: number, month: number): string {
  return buildSeasonVoteTitle(year, month);
}

export function buildDefaultVoteTimes(
  now: Date = new Date(),
  days = 14
): { startTime: string; endTime: string } {
  const start = new Date(now.getTime());
  const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  return { startTime: start.toISOString(), endTime: end.toISOString() };
}

export function seasonMonthLabel(month: number): string {
  return `${month} 月（${seasonNameOfMonth(month)}）`;
}

/** 把管理员输入的逗号/换行分隔标签归一化为去重数组。 */
export function parseVoteTagInput(value: string, limit = 20): string[] {
  if (limit <= 0) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of value.split(/[,，、\n]+/)) {
    const tag = part.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag.slice(0, 20));
    if (tags.length >= limit) break;
  }
  return tags;
}

/** 草稿期次的前台入口走管理员预览地址，避免误开 404。 */
export function buildAdminVoteFrontPath(poll: {
  id: number;
  status: VotePollStatus;
}): string {
  return poll.status === "draft" ? `/vote/${poll.id}?preview=1` : `/vote/${poll.id}`;
}

export function buildTopNVoteList(
  options: ReadonlyArray<AdminVoteOption>,
  count: number
): string {
  const limit = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (limit === 0) return "";
  return [...options]
    .filter((option) => !option.hidden)
    .sort((a, b) => {
      if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
      const aDate = a.airDate || "9999-99-99";
      const bDate = b.airDate || "9999-99-99";
      if (aDate !== bDate) return aDate < bDate ? -1 : 1;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.id - b.id;
    })
    .slice(0, limit)
    .map(
      (option, index) =>
        `${index + 1}. ${option.title}（${
          option.bgmid === null ? "自定义作品" : `BGM ID: ${option.bgmid}`
        }） - ${option.voteCount} 票`
    )
    .join("\n");
}
