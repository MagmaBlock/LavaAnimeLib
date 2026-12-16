import { getBangumiCalendar as fetchBangumiCalendar } from "./api.js";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";
import { log } from "../../../common/tools/logger.js";
import type { IsoWeekday } from "../../../common/tools/beijing-time.js";

/** settings 表里的私有快照键，绝不能加入公开设置白名单。 */
export const CALENDAR_SNAPSHOT_KEY = "bangumi_calendar_snapshot";
export const CALENDAR_TTL_MS = 6 * 60 * 60 * 1000;
export const CALENDAR_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
export const CALENDAR_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface BangumiCalendarImages {
  large: string | null;
  common: string | null;
  medium: string | null;
  small: string | null;
  grid: string | null;
}

export interface BangumiCalendarItem {
  id: number;
  name: string;
  name_cn: string | null;
  images: BangumiCalendarImages | null;
  ratingScore: number | null;
  ratingRank: number | null;
  date: string | null;
}

export interface BangumiCalendarWeekday {
  weekday: IsoWeekday;
  items: BangumiCalendarItem[];
}

export interface BangumiCalendarSnapshot {
  fetchedAt: number;
  weekdays: BangumiCalendarWeekday[];
}

export interface BangumiCalendarResult {
  weekdays: BangumiCalendarWeekday[];
  fetchedAt: number;
  stale: boolean;
  source: "bangumi" | "snapshot";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toPositiveInt(value: unknown): number | null {
  const numeric =
    typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : typeof value === "number"
        ? value
        : Number.NaN;
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

function toFiniteNumber(value: unknown): number | null {
  const numeric =
    typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : typeof value === "number"
        ? value
        : Number.NaN;
  return Number.isFinite(numeric) ? numeric : null;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeItem(raw: unknown): BangumiCalendarItem | null {
  const object = asRecord(raw);
  if (!object) return null;
  const id = toPositiveInt(object.id);
  if (!id) return null;

  const name = nonEmptyString(object.name) ?? "";
  const nameCn = nonEmptyString(object.name_cn);
  if (!name && !nameCn) return null;

  const imagesRaw = asRecord(object.images);
  const images: BangumiCalendarImages | null = imagesRaw
    ? {
        large: nonEmptyString(imagesRaw.large),
        common: nonEmptyString(imagesRaw.common),
        medium: nonEmptyString(imagesRaw.medium),
        small: nonEmptyString(imagesRaw.small),
        grid: nonEmptyString(imagesRaw.grid),
      }
    : null;

  const ratingRaw = asRecord(object.rating);
  const ratingScore =
    toFiniteNumber(ratingRaw?.score) ??
    toFiniteNumber(object.rating_score) ??
    toFiniteNumber(object.ratingScore);
  const ratingRank =
    toPositiveInt(object.rank) ??
    toPositiveInt(ratingRaw?.rank) ??
    toPositiveInt(object.ratingRank);
  const date = nonEmptyString(object.air_date) ?? nonEmptyString(object.date);

  return { id, name, name_cn: nameCn, images, ratingScore, ratingRank, date };
}

function collectWeekdays(
  groups: Array<{ weekday: IsoWeekday; items: unknown }>
): BangumiCalendarWeekday[] | null {
  const byWeekday = new Map<IsoWeekday, Map<number, BangumiCalendarItem>>();
  for (const group of groups) {
    const itemsRaw = Array.isArray(group.items) ? group.items : [];
    let map = byWeekday.get(group.weekday);
    if (!map) {
      map = new Map();
      byWeekday.set(group.weekday, map);
    }
    for (const itemRaw of itemsRaw) {
      const item = normalizeItem(itemRaw);
      if (!item || map.has(item.id)) continue;
      map.set(item.id, item);
    }
  }

  let totalItems = 0;
  const weekdays: BangumiCalendarWeekday[] = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    const map = byWeekday.get(weekday as IsoWeekday);
    if (!map) continue;
    const items = [...map.values()];
    if (items.length === 0) continue;
    totalItems += items.length;
    weekdays.push({ weekday: weekday as IsoWeekday, items });
  }
  return totalItems > 0 ? weekdays : null;
}

/** 把 Bangumi `/calendar` 原始响应归一化为按 ISO 星期 1–7 分组的条目。 */
export function normalizeBangumiCalendar(raw: unknown): BangumiCalendarWeekday[] | null {
  if (!Array.isArray(raw)) return null;
  const groups: Array<{ weekday: IsoWeekday; items: unknown }> = [];
  for (const groupRaw of raw) {
    const group = asRecord(groupRaw);
    if (!group) continue;
    const weekdayObject = asRecord(group.weekday);
    const weekdayId = toPositiveInt(weekdayObject ? weekdayObject.id : group.weekday);
    if (!weekdayId || weekdayId > 7) continue;
    groups.push({ weekday: weekdayId as IsoWeekday, items: group.items });
  }
  return collectWeekdays(groups);
}

function parseSnapshot(raw: unknown): BangumiCalendarSnapshot | null {
  const object = asRecord(raw);
  if (!object) return null;
  const fetchedAt = toFiniteNumber(object.fetchedAt);
  if (!fetchedAt || fetchedAt <= 0) return null;
  if (!Array.isArray(object.weekdays)) return null;

  const groups: Array<{ weekday: IsoWeekday; items: unknown }> = [];
  for (const groupRaw of object.weekdays) {
    const group = asRecord(groupRaw);
    if (!group) continue;
    const weekdayId = toPositiveInt(group.weekday);
    if (!weekdayId || weekdayId > 7) continue;
    groups.push({ weekday: weekdayId as IsoWeekday, items: group.items });
  }
  const weekdays = collectWeekdays(groups);
  if (!weekdays) return null;
  return { fetchedAt, weekdays };
}

let memory: BangumiCalendarSnapshot | null = null;
let inflight: Promise<BangumiCalendarResult | null> | null = null;
let failureUntil = 0;
let snapshotCache: BangumiCalendarSnapshot | null | undefined = undefined;

async function loadSnapshot(now: number): Promise<BangumiCalendarSnapshot | null> {
  if (snapshotCache !== undefined) {
    if (snapshotCache && now - snapshotCache.fetchedAt > CALENDAR_SNAPSHOT_MAX_AGE_MS) return null;
    return snapshotCache;
  }
  try {
    const raw = await getSiteSetting(CALENDAR_SNAPSHOT_KEY);
    const parsed = parseSnapshot(raw);
    snapshotCache = parsed;
    if (parsed && now - parsed.fetchedAt > CALENDAR_SNAPSHOT_MAX_AGE_MS) return null;
    return parsed;
  } catch (error) {
    log.warn({ err: error }, "读取 Bangumi 日历快照失败");
    snapshotCache = null;
    return null;
  }
}

async function snapshotResult(now: number): Promise<BangumiCalendarResult | null> {
  const snapshot = await loadSnapshot(now);
  if (!snapshot) return null;
  return {
    weekdays: snapshot.weekdays,
    fetchedAt: snapshot.fetchedAt,
    stale: true,
    source: "snapshot",
  };
}

async function refreshCalendar(): Promise<BangumiCalendarResult | null> {
  try {
    const raw = await fetchBangumiCalendar();
    const weekdays = normalizeBangumiCalendar(raw);
    if (!weekdays) throw new Error("Bangumi calendar response is empty or invalid");
    const fetchedAt = Date.now();
    memory = { fetchedAt, weekdays };
    failureUntil = 0;
    const snapshot: BangumiCalendarSnapshot = { fetchedAt, weekdays };
    snapshotCache = snapshot;
    try {
      await setSiteSetting(CALENDAR_SNAPSHOT_KEY, snapshot);
    } catch (error) {
      log.warn({ err: error }, "写入 Bangumi 日历快照失败");
    }
    return { weekdays, fetchedAt, stale: false, source: "bangumi" };
  } catch (error) {
    failureUntil = Date.now() + CALENDAR_FAILURE_BACKOFF_MS;
    log.warn({ err: error }, "获取 Bangumi 日历失败");
    return snapshotResult(Date.now());
  }
}

export async function getBangumiCalendar(): Promise<BangumiCalendarResult | null> {
  const now = Date.now();
  if (memory && now - memory.fetchedAt < CALENDAR_TTL_MS) {
    return {
      weekdays: memory.weekdays,
      fetchedAt: memory.fetchedAt,
      stale: false,
      source: "bangumi",
    };
  }
  if (inflight) return inflight;
  if (now < failureUntil) {
    return snapshotResult(now);
  }
  const promise = refreshCalendar();
  inflight = promise;
  const clear = () => {
    if (inflight === promise) inflight = null;
  };
  promise.then(clear, clear);
  return promise;
}

export function resetBangumiCalendarCacheForTest(): void {
  memory = null;
  inflight = null;
  failureUntil = 0;
  snapshotCache = undefined;
}
