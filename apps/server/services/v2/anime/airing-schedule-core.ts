import type {
  AiringScheduleDay,
  AiringScheduleItem,
  AiringWeekday,
} from "@lavaanime/shared";
import { isSpecialFile, parseRecentFileName } from "./recent-update-parse.js";
import { resolveFileEpisode } from "../../../common/tools/episode-normalize.js";
import { isAnimeSentinelBgmid } from "../../../common/tools/anime-identity.js";
import {
  convertJstSlot,
  getWeekDates,
  parseAirTime,
  parseDateString,
  parseFlexibleDateString,
  WEEKDAY_LABELS,
  type AirSlot,
  type IsoWeekday,
} from "../../../common/tools/beijing-time.js";

const VIDEO_EXTENSIONS = new Set([
  "mkv",
  "mp4",
  "avi",
  "webm",
  "mov",
  "ts",
  "m2ts",
  "rmvb",
  "flv",
  "wmv",
]);

export interface RawEpisodeFile {
  /** 相对番剧目录的文件路径（含文件名），用于多节点去重与特典识别 */
  relativePath: string;
  name: string;
  firstSeenAt: number | null;
}

export interface SiteEpisodeStats {
  latestEpisode: string | null;
  latestUpdatedAt: number | null;
  fileTimes: number[];
}

export interface SiteEpisodeEntry {
  episode: string;
  numeric: number;
  /** 该集最早入库时间（多字幕组/多节点取最早） */
  firstSeenAt: number | null;
}

export interface SiteEpisodeSet extends SiteEpisodeStats {
  /** 去重后的正片集列表，按集号升序 */
  episodes: SiteEpisodeEntry[];
}

export function isVideoFileName(
  name: string,
  parsed: ReturnType<typeof parseRecentFileName>
): boolean {
  if (!parsed) return false;
  if (parsed.extensionName?.type === "video") return true;
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_EXTENSIONS.has(extension);
}

function isVideoFile(name: string, parsed: ReturnType<typeof parseRecentFileName>): boolean {
  return isVideoFileName(name, parsed);
}

export function parseSiteEpisodeFile(
  name: string,
  relativePath: string,
  options: { episodeStart: number | null; eps: number | null }
): { episode: string; numeric: number } | null {
  const parsed = parseRecentFileName(name);
  if (!parsed || !isVideoFile(name, parsed)) return null;
  if (isSpecialFile(name, relativePath)) return null;

  const resolution = resolveFileEpisode(parsed.episode, "video", {
    episode_start: options.episodeStart,
    eps: options.eps,
  });
  const episode = resolution.episode;
  if (episode == null || episode === "") return null;
  const numeric = Number(episode);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return { episode, numeric };
}

export function computeSiteEpisodeSet(
  files: RawEpisodeFile[],
  options: { episodeStart: number | null; eps: number | null }
): SiteEpisodeSet {
  const deduped = new Map<
    string,
    { episode: string; numeric: number; firstSeenAt: number | null }
  >();

  for (const file of files) {
    const parsed = parseSiteEpisodeFile(file.name, file.relativePath, options);
    if (!parsed) continue;
    const existing = deduped.get(file.relativePath);
    if (!existing) {
      deduped.set(file.relativePath, { ...parsed, firstSeenAt: file.firstSeenAt });
      continue;
    }
    if (
      file.firstSeenAt != null &&
      (existing.firstSeenAt == null || file.firstSeenAt < existing.firstSeenAt)
    ) {
      existing.firstSeenAt = file.firstSeenAt;
    }
  }

  let latestEpisode: string | null = null;
  let latestNumeric = Number.NEGATIVE_INFINITY;
  let latestUpdatedAt: number | null = null;
  const fileTimes: number[] = [];
  const byNumeric = new Map<number, SiteEpisodeEntry>();

  for (const entry of deduped.values()) {
    if (entry.numeric > latestNumeric) {
      latestNumeric = entry.numeric;
      latestEpisode = entry.episode;
    }
    if (entry.firstSeenAt != null) {
      fileTimes.push(entry.firstSeenAt);
      if (latestUpdatedAt == null || entry.firstSeenAt > latestUpdatedAt) {
        latestUpdatedAt = entry.firstSeenAt;
      }
    }
    const existingEpisode = byNumeric.get(entry.numeric);
    if (!existingEpisode) {
      byNumeric.set(entry.numeric, {
        episode: entry.episode,
        numeric: entry.numeric,
        firstSeenAt: entry.firstSeenAt,
      });
    } else if (
      entry.firstSeenAt != null &&
      (existingEpisode.firstSeenAt == null || entry.firstSeenAt < existingEpisode.firstSeenAt)
    ) {
      existingEpisode.firstSeenAt = entry.firstSeenAt;
    }
  }

  const episodes = [...byNumeric.values()].sort((a, b) => a.numeric - b.numeric);
  return { latestEpisode, latestUpdatedAt, fileTimes, episodes };
}

export function computeSiteEpisodeStats(
  files: RawEpisodeFile[],
  options: { episodeStart: number | null; eps: number | null }
): SiteEpisodeStats {
  const { latestEpisode, latestUpdatedAt, fileTimes } = computeSiteEpisodeSet(files, options);
  return { latestEpisode, latestUpdatedAt, fileTimes };
}

export function hasUpdateInRange(
  fileTimes: number[],
  startMs: number,
  endMs: number
): boolean {
  return fileTimes.some((time) => time >= startMs && time < endMs);
}

const WEEKDAY_CHAR_MAP: Record<string, IsoWeekday> = {
  "1": 1,
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

export function parseChineseWeekday(value: string | null | undefined): IsoWeekday | null {
  if (!value) return null;
  const match = /(?:星期|周|礼拜)\s*([一二三四五六日天1-7])/.exec(value.trim());
  if (!match) return null;
  return WEEKDAY_CHAR_MAP[match[1]] ?? null;
}

function pickInfobox(
  infobox: Record<string, string | null | undefined> | null | undefined,
  keys: string[]
): string | null {
  if (!infobox) return null;
  for (const key of keys) {
    const value = infobox[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

export interface AnimeMetadataSlotInput {
  subjectDate?: string | null;
  episodeAirdate?: string | null;
  infobox?: Record<string, string | null | undefined> | null;
}

/**
 * 从本地 Bangumi 元数据推导放送时段：
 * 优先 episodes 首集 airdate → subjects.date 完整日期 → infobox 放送开始；
 * 时间取 infobox 放送时间/放送时刻，星期兜底取 infobox 放送星期。
 * 只有 `YYYY-MM` 等无法确定星期的值不猜测。
 */
export function deriveMetadataSlot(input: AnimeMetadataSlotInput): AirSlot | null {
  const infobox = input.infobox ?? null;
  const explicitDate =
    parseDateString(input.episodeAirdate) ??
    parseDateString(input.subjectDate) ??
    parseFlexibleDateString(pickInfobox(infobox, ["放送开始"]));
  const timeText = pickInfobox(infobox, ["放送时间", "放送时刻"]);
  const time = parseAirTime(timeText);
  const weekdayHint = parseChineseWeekday(pickInfobox(infobox, ["放送星期"]));

  if (explicitDate) {
    const slot = convertJstSlot({
      date: explicitDate.date,
      time: time ? timeText : null,
      weekday: weekdayHint,
    });
    if (slot) return slot;
  }
  if (weekdayHint) {
    return convertJstSlot({
      weekday: weekdayHint,
      time: time ? timeText : null,
    });
  }
  return null;
}

export function parseSiteBgmid(value: string | null | undefined): number | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  if (isAnimeSentinelBgmid(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function buildBangumiUrl(bgmid: number | null | undefined): string | null {
  if (typeof bgmid !== "number" || !Number.isInteger(bgmid) || bgmid <= 0) return null;
  return `https://bgm.tv/subject/${bgmid}`;
}

export function cleanAnimeTitle(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/\[BDRip\]|\[NSFW\]/gi, "").replace(/\s+/g, " ").trim();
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

  const idA = a.animeId ?? a.bgmid ?? 0;
  const idB = b.animeId ?? b.bgmid ?? 0;
  return idA - idB;
}

export function compareUnscheduledItems(a: AiringScheduleItem, b: AiringScheduleItem): number {
  if (a.updatedToday !== b.updatedToday) return a.updatedToday ? -1 : 1;
  const ratingA = a.ratingScore ?? -1;
  const ratingB = b.ratingScore ?? -1;
  if (ratingA !== ratingB) return ratingB - ratingA;
  const byName = a.name.localeCompare(b.name, "zh-CN");
  if (byName !== 0) return byName;
  const idA = a.animeId ?? a.bgmid ?? 0;
  const idB = b.animeId ?? b.bgmid ?? 0;
  return idA - idB;
}

export function sortScheduleItems(items: AiringScheduleItem[]): AiringScheduleItem[] {
  return [...items].sort(compareScheduleItems);
}

export function sortUnscheduledItems(items: AiringScheduleItem[]): AiringScheduleItem[] {
  return [...items].sort(compareUnscheduledItems);
}

export function buildScheduleDays(
  items: AiringScheduleItem[],
  today: string
): { days: AiringScheduleDay[]; unscheduled: AiringScheduleItem[] } {
  const weekDates = getWeekDates(today);
  const buckets = new Map<AiringWeekday, AiringScheduleItem[]>();
  for (let weekday = 1; weekday <= 7; weekday++) {
    buckets.set(weekday as AiringWeekday, []);
  }
  const unscheduled: AiringScheduleItem[] = [];

  for (const item of items) {
    if (item.weekday == null) {
      unscheduled.push(item);
    } else {
      buckets.get(item.weekday)?.push(item);
    }
  }

  const days: AiringScheduleDay[] = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    const day = weekday as AiringWeekday;
    const date = weekDates[weekday - 1] ?? today;
    days.push({
      weekday: day,
      label: WEEKDAY_LABELS[day],
      date,
      isToday: date === today,
      items: sortScheduleItems(buckets.get(day) ?? []),
    });
  }

  return { days, unscheduled: sortUnscheduledItems(unscheduled) };
}
