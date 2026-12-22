export interface ParsedBangumiVoteOption {
  bgmid: number;
  title: string;
  originalTitle: string | null;
  poster: string | null;
  airDate: string | null;
  tags: string[];
  summary: string;
  platform: string | null;
}

const NOISE_TAGS = new Set(["日本", "动画"]);
const MAX_TAGS = 5;

const PLATFORM_ALIASES: Record<string, string> = {
  tv: "TV",
  tva: "TV",
  电视动画: "TV",
  電視動畫: "TV",
  web: "WEB",
  网络动画: "WEB",
  網絡動畫: "WEB",
  ova: "OVA",
  oad: "OVA",
  剧场版: "剧场版",
  劇場版: "剧场版",
  动画电影: "剧场版",
  動畫電影: "剧场版",
  电影: "剧场版",
  电影版: "剧场版",
  映画: "剧场版",
  动态漫画: "动态漫画",
  動態漫畫: "动态漫画",
  其他: "其他",
  other: "其他",
};

const DERIVABLE_PLATFORMS: Record<string, true> = {
  TV: true,
  WEB: true,
  OVA: true,
  剧场版: true,
  动态漫画: true,
  其他: true,
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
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

function normalizeAirDate(raw: unknown): string | null {
  const value = nonEmptyString(raw);
  if (!value) return null;
  const full = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (full) return `${full[1]}-${full[2]}-${full[3]}`;
  const monthOnly = /^(\d{4})-(\d{2})$/.exec(value);
  if (monthOnly) return `${monthOnly[1]}-${monthOnly[2]}-01`;
  return null;
}

function normalizePoster(imagesRaw: Record<string, unknown> | null): string | null {
  if (!imagesRaw) return null;
  return (
    nonEmptyString(imagesRaw.large) ??
    nonEmptyString(imagesRaw.common) ??
    nonEmptyString(imagesRaw.medium) ??
    nonEmptyString(imagesRaw.small) ??
    nonEmptyString(imagesRaw.grid)
  );
}

function canonicalizePlatform(value: string): string {
  const trimmed = value.trim();
  return PLATFORM_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}

function pickPlatformCandidate(object: Record<string, unknown>): string | null {
  const direct = nonEmptyString(object.platform);
  if (direct) return canonicalizePlatform(direct);

  const candidates: string[] = [];
  if (Array.isArray(object.meta_tags)) {
    for (const item of object.meta_tags) {
      const name = nonEmptyString(item);
      if (name) candidates.push(name);
    }
  }
  if (Array.isArray(object.tags)) {
    for (const item of object.tags) {
      const name = nonEmptyString(asRecord(item)?.name);
      if (name) candidates.push(name);
    }
  }
  for (const candidate of candidates) {
    const canonical = canonicalizePlatform(candidate);
    if (DERIVABLE_PLATFORMS[canonical]) return canonical;
  }
  return null;
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const entries: Array<{ name: string; count: number; index: number }> = [];
  raw.forEach((itemRaw, index) => {
    const item = asRecord(itemRaw);
    if (!item) return;
    const name = nonEmptyString(item.name);
    if (!name) return;
    if (name.length > 20) return;
    if (/^[\d\s]+$/.test(name)) return;
    if (NOISE_TAGS.has(name)) return;
    const count = toFiniteNumber(item.count) ?? 0;
    entries.push({ name, count, index });
  });
  entries.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.index - b.index;
  });
  const tags: string[] = [];
  for (const entry of entries) {
    if (tags.includes(entry.name)) continue;
    tags.push(entry.name);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

/** 把 Bangumi 搜索条目或单个条目详情归一化为投票候选番。空标题/异常条目返回 null。 */
export function parseBangumiSubjectForVote(raw: unknown): ParsedBangumiVoteOption | null {
  const object = asRecord(raw);
  if (!object) return null;
  const bgmid = toPositiveInt(object.id);
  if (!bgmid) return null;

  const name = nonEmptyString(object.name);
  const nameCn = nonEmptyString(object.name_cn);
  const title = nameCn ?? name;
  if (!title) return null;

  const imagesRaw = asRecord(object.images);
  const poster = normalizePoster(imagesRaw);
  const airDate =
    normalizeAirDate(object.air_date) ?? normalizeAirDate(object.date);
  const tags = normalizeTags(object.tags);
  const summary = nonEmptyString(object.summary) ?? "";
  const platform = pickPlatformCandidate(object);

  return {
    bgmid,
    title: title.slice(0, 255),
    originalTitle: name ? name.slice(0, 255) : null,
    poster,
    airDate,
    tags,
    summary,
    platform: platform ? platform.slice(0, 32) : null,
  };
}

function compareParsedOptions(a: ParsedBangumiVoteOption, b: ParsedBangumiVoteOption): number {
  const aDate = a.airDate ?? "9999-99-99";
  const bDate = b.airDate ?? "9999-99-99";
  if (aDate !== bDate) return aDate < bDate ? -1 : 1;
  return a.bgmid - b.bgmid;
}

/** 提取搜索响应中的原始条目数组；供导入层在解析前做里番/地区判定。 */
export function getBangumiSearchItems(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  const object = asRecord(raw);
  if (object && Array.isArray(object.data)) return object.data;
  return [];
}

export function getBangumiSearchRawLength(raw: unknown): number {
  return getBangumiSearchItems(raw).length;
}

export function getBangumiSearchTotal(raw: unknown): number {
  if (Array.isArray(raw)) return raw.length;
  const object = asRecord(raw);
  const total = toFiniteNumber(object?.total);
  if (total !== null && total >= 0) return Math.floor(total);
  // 缺少 total 时返回 0（未知），避免用当前页条数充当总数导致提前结束翻页。
  return 0;
}

/** 解析 Bangumi 搜索响应：去重、过滤异常条目，并按开播日期升序。 */
export function parseBangumiSearchResults(raw: unknown): ParsedBangumiVoteOption[] {
  const data = getBangumiSearchItems(raw);
  const map = new Map<number, ParsedBangumiVoteOption>();
  for (const item of data) {
    const parsed = parseBangumiSubjectForVote(item);
    if (!parsed || map.has(parsed.bgmid)) continue;
    map.set(parsed.bgmid, parsed);
  }
  return [...map.values()].sort(compareParsedOptions);
}
