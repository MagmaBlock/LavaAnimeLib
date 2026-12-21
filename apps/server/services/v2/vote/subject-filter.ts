/**
 * Bangumi 导入候选过滤：
 * - 里番/成人向条目直接拦截，绝不进入候选库；
 * - 默认预隐藏非日本或非 TV/WEB 条目，但只在新建条目时生效。
 *
 * 这些判定依赖 Bangumi 搜索返回的原始字段（nsfw / tags[].count / meta_tags），
 * 因此必须在 parseBangumiSubjectForVote 之前执行。
 */

const R18_HARD_TAGS: Record<string, true> = {
  r18: true,
  "r-18": true,
  "r18+": true,
  r18g: true,
  "r-18g": true,
  "18禁": true,
  "18+": true,
  hentai: true,
  エロアニメ: true,
  アダルトアニメ: true,
  成人动画: true,
  成人動畫: true,
  成人向: true,
  成人向け: true,
};

// 用户玩梗会把正常番标成「里番」（如 BanG Dream!），单看标签名会误杀；
// 正常擦边 TV（如 478555）的「里番」占比也只有约 5%。
// 因此里番/裏番同时要求至少 2 个用户标记，且占该条目全部标签计数的 15% 以上；
// 699329 这类真正的成人条目通常只有少量标签，命中时占比约 30%。
const R18_SOFT_TAGS: Record<string, true> = {
  里番: true,
  裏番: true,
};
const R18_SOFT_MIN_COUNT = 2;
const R18_SOFT_MIN_SHARE = 0.15;

const JAPAN_ANIMATION_MARKERS: Record<string, true> = {
  日本动画: true,
  日漫: true,
};
const NON_JAPAN_REGION_TAGS: Record<string, true> = {
  中国: true,
  中國: true,
  国产: true,
  國產: true,
  国漫: true,
  國漫: true,
  美国: true,
  美國: true,
  欧美: true,
  歐美: true,
  英国: true,
  英國: true,
  法国: true,
  法國: true,
  德国: true,
  德國: true,
  韩国: true,
  韓國: true,
  俄罗斯: true,
  俄羅斯: true,
  加拿大: true,
  澳大利亚: true,
  澳洲: true,
  泰国: true,
  泰國: true,
  台湾: true,
  台灣: true,
  香港: true,
};

const JAPANESE_KANA = /[\u3040-\u309f\u30a0-\u30ff\u31f0-\u31ff]/;

interface BangumiTagEntry {
  name: string;
  count: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function tagEntries(raw: unknown): BangumiTagEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: BangumiTagEntry[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const name = item.trim();
      if (name) entries.push({ name, count: 1 });
      continue;
    }
    const record = asRecord(item);
    if (!record) continue;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (!name) continue;
    const count =
      typeof record.count === "number" && Number.isFinite(record.count)
        ? Math.max(0, Math.floor(record.count))
        : 1;
    entries.push({ name, count });
  }
  return entries;
}

function metaTagNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeTagName(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, "");
}

function matchesHardR18Tag(names: readonly string[]): boolean {
  return names.some((name) => R18_HARD_TAGS[normalizeTagName(name)] === true);
}

/**
 * 判断一条 Bangumi 原始条目是否属于里番/成人向，导入时必须直接跳过。
 * 优先信任 nsfw；再识别明确标签。里番/裏番需通过计数占比守卫，避免玩梗误杀。
 */
export function isR18OrHentaiSubject(subject: unknown): boolean {
  const record = asRecord(subject);
  if (!record) return false;
  if (record.nsfw === true) return true;

  const metaTags = metaTagNames(record.meta_tags);
  if (matchesHardR18Tag(metaTags)) return true;
  if (metaTags.some((tag) => R18_SOFT_TAGS[tag] === true)) return true;

  const tags = tagEntries(record.tags);
  if (matchesHardR18Tag(tags.map((tag) => tag.name))) return true;

  const total = tags.reduce((sum, tag) => sum + tag.count, 0);
  return tags.some(
    (tag) =>
      R18_SOFT_TAGS[tag.name] === true &&
      tag.count >= R18_SOFT_MIN_COUNT &&
      total > 0 &&
      tag.count / total >= R18_SOFT_MIN_SHARE
  );
}

function hasJapaneseSignal(record: Record<string, unknown>): boolean {
  if (metaTagNames(record.meta_tags).includes("日本")) return true;
  const tags = tagEntries(record.tags).map((tag) => tag.name);
  if (tags.includes("日本")) return true;
  if (tags.some((tag) => JAPAN_ANIMATION_MARKERS[tag] === true)) return true;
  const names = [record.name, record.name_cn]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return JAPANESE_KANA.test(names);
}

/**
 * 是否应在「自动预隐藏非日本 / 非 TV·WEB」开启时把新建条目设为 hidden。
 * 平台已由 parseBangumiSubjectForVote 归一化为 TV / WEB / 剧场版 等。
 */
export function shouldAutoHideBangumiSubject(
  subject: unknown,
  platform: string | null
): boolean {
  if (platform !== "TV" && platform !== "WEB") return true;
  const record = asRecord(subject);
  if (!record) return false;

  const metaTags = metaTagNames(record.meta_tags);
  if (metaTags.includes("日本")) return false;
  if (metaTags.some((tag) => NON_JAPAN_REGION_TAGS[tag] === true)) return true;

  const tags = tagEntries(record.tags).map((tag) => tag.name);
  if (tags.includes("日本")) return false;
  if (tags.some((tag) => NON_JAPAN_REGION_TAGS[tag] === true)) return true;

  return !hasJapaneseSignal(record);
}
