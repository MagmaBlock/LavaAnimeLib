export const BEIJING_TIMEZONE = "Asia/Shanghai";
export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const WEEKDAY_LABELS: Record<IsoWeekday, string> = {
  1: "周一",
  2: "周二",
  3: "周三",
  4: "周四",
  5: "周五",
  6: "周六",
  7: "周日",
};

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
  date: string;
  weekday: IsoWeekday;
}

export interface AirSlot {
  airDate: string | null;
  airTime: string | null;
  weekday: IsoWeekday | null;
}

const DATE_STRING_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const FLEXIBLE_DATE_PATTERN = /(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/;
const AIR_TIME_PATTERN = /(?:^|[^\d])(\d{1,2})\s*[:：]\s*(\d{2})(?!\d)/;
const SEASON_TYPES = ["1月冬", "4月春", "7月夏", "10月秋"] as const;

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function partsFromUtcMs(ms: number): CalendarDate {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const jsDay = date.getUTCDay();
  const weekday = (jsDay === 0 ? 7 : jsDay) as IsoWeekday;
  return {
    year,
    month,
    day,
    date: `${year}-${pad2(month)}-${pad2(day)}`,
    weekday,
  };
}

function makeCalendarDate(year: number, month: number, day: number): CalendarDate | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const parsed = new Date(ms);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return partsFromUtcMs(ms);
}

export function toBeijingDateParts(date: Date = new Date()): CalendarDate {
  return partsFromUtcMs(date.getTime() + BEIJING_OFFSET_MS);
}

export function beijingDateString(date: Date = new Date()): string {
  return toBeijingDateParts(date).date;
}

export function beijingDayRangeMs(date: Date = new Date()): { start: number; end: number } {
  const parts = toBeijingDateParts(date);
  const start = Date.UTC(parts.year, parts.month - 1, parts.day) - BEIJING_OFFSET_MS;
  return { start, end: start + 24 * 60 * 60 * 1000 };
}

export function parseDateString(value: string | null | undefined): CalendarDate | null {
  if (!value) return null;
  const match = DATE_STRING_PATTERN.exec(value.trim());
  if (!match) return null;
  return makeCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function parseFlexibleDateString(value: string | null | undefined): CalendarDate | null {
  if (!value) return null;
  const match = FLEXIBLE_DATE_PATTERN.exec(value.trim());
  if (!match) return null;
  return makeCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function addDaysToDateString(date: string, delta: number): string {
  const parts = parseDateString(date);
  if (!parts) return date;
  const ms = Date.UTC(parts.year, parts.month - 1, parts.day) + delta * 24 * 60 * 60 * 1000;
  return partsFromUtcMs(ms).date;
}

export function isoWeekdayOfDateString(date: string): IsoWeekday | null {
  return parseDateString(date)?.weekday ?? null;
}

export function getWeekDates(today: string): string[] {
  const parts = parseDateString(today);
  if (!parts) return [];
  const mondayOffset = -(parts.weekday - 1);
  return Array.from({ length: 7 }, (_, index) =>
    addDaysToDateString(today, mondayOffset + index)
  );
}

export function seasonTypeForMonth(month: number): string {
  const normalized = Math.min(Math.max(Math.floor(month), 1), 12);
  return SEASON_TYPES[Math.floor((normalized - 1) / 3)];
}

export function currentBeijingSeason(date: Date = new Date()): { year: string; type: string } {
  const parts = toBeijingDateParts(date);
  return { year: `${parts.year}年`, type: seasonTypeForMonth(parts.month) };
}

export function seasonMonthOfType(type: string | null | undefined): number | null {
  if (!type) return null;
  const match = /^(\d{1,2})月/.exec(type.trim());
  if (!match) return null;
  const month = Number(match[1]);
  return month >= 1 && month <= 12 ? month : null;
}

export function parseAirTime(
  value: string | null | undefined
): { hour: number; minute: number } | null {
  if (!value) return null;
  const match = AIR_TIME_PATTERN.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 29 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export interface JstSlotInput {
  date?: string | null;
  weekday?: number | null;
  time?: string | null;
}

/**
 * 把日本放送日/时刻（支持 24:00–29:59 深夜表记）换算为北京时间。
 */
export function convertJstSlot(input: JstSlotInput): AirSlot | null {
  const dateParts = input.date ? parseDateString(input.date) : null;
  const weekdayHint =
    typeof input.weekday === "number" &&
    Number.isInteger(input.weekday) &&
    input.weekday >= 1 &&
    input.weekday <= 7
      ? (input.weekday as IsoWeekday)
      : null;
  if (!dateParts && !weekdayHint) return null;

  const time = parseAirTime(input.time ?? null);
  if (!time) {
    if (dateParts) {
      return { airDate: dateParts.date, airTime: null, weekday: dateParts.weekday };
    }
    return { airDate: null, airTime: null, weekday: weekdayHint };
  }

  // 没有具体日期时用一个已知星期的参考日期（2024-01-01 是周一）推算星期偏移。
  const referenceUtcMs = dateParts
    ? Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day)
    : Date.UTC(2024, 0, 1) + ((weekdayHint as IsoWeekday) - 1) * 24 * 60 * 60 * 1000;
  const totalMinutes = time.hour * 60 + time.minute;
  const dayShift = Math.floor(totalMinutes / 1440);
  const minuteOfDay = totalMinutes % 1440;
  // JST(UTC+9) → 北京时间(UTC+8) 即提前 1 小时。
  const beijingWallMs =
    referenceUtcMs + dayShift * 24 * 60 * 60 * 1000 + minuteOfDay * 60 * 1000 - 60 * 60 * 1000;
  const parts = partsFromUtcMs(beijingWallMs);
  const clock = new Date(beijingWallMs);
  return {
    airDate: dateParts ? parts.date : null,
    airTime: `${pad2(clock.getUTCHours())}:${pad2(clock.getUTCMinutes())}`,
    weekday: parts.weekday,
  };
}
