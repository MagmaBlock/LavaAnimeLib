import type { AnimeFileItem, FileParseResult } from "@lavaanime/shared";
import type {
  SubtitleAutoSelection,
  SubtitleFormat,
  SubtitleLanguage,
  SubtitlePreference,
  SubtitleTrack,
} from "./subtitle-types";
import { subtitleFormatFromFileName } from "./subtitle-format";

const LANGUAGE_LABELS: Record<SubtitleLanguage, string> = {
  "zh-Hans": "简中",
  "zh-Hant": "繁中",
  "zh-Hans-Hant": "简繁",
  "zh-Hans-JP": "简日",
  "zh-Hant-JP": "繁日",
  "zh-Hans-Hant-JP": "简繁日",
  zh: "中文",
  ja: "日语",
  en: "英语",
  ko: "韩语",
  other: "其他",
};

const FORMAT_RANK: Record<SubtitleFormat, number> = {
  ass: 4,
  ssa: 3,
  srt: 2,
  vtt: 1,
  unknown: 0,
};

const QUALITY_SOURCE_PATTERN =
  /(1080p|720p|480p|2160p|4k|8k|webrip|web-dl|webdl|bdrip|bd|dvdrip|dvd|hevc|avc|x26[45]|h26[45]|10bit|8bit|aac|flac|opus|mp4|mkv|ass|ssa|srt|vtt|sub|subs|fonts?|v[23])/i;

const SPECIAL_TOKEN_PATTERN =
  /(?:^|[^a-z0-9])(?:sp|ova|oad|ncop|nced)\s*\d{0,3}(?:[^a-z0-9]|$)/i;

export function subtitleLanguageLabel(language: SubtitleLanguage): string {
  return LANGUAGE_LABELS[language];
}

function extensionFromFile(file: AnimeFileItem): string | null {
  const raw = file.parseResult?.extensionName?.raw;
  if (raw) return raw.toLowerCase();
  const ext = file.name.split(".").pop()?.toLowerCase();
  return ext ?? null;
}

function formatFromFile(file: AnimeFileItem): SubtitleFormat {
  const fromName = subtitleFormatFromFileName(file.name);
  if (fromName !== "unknown") return fromName;
  const raw = extensionFromFile(file);
  if (raw === "ass" || raw === "ssa" || raw === "srt" || raw === "vtt") {
    return raw;
  }
  return "unknown";
}

function normalizeKey(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .toLowerCase()
    .replace(/[\s._\-&+()[\]【】{}]+/g, "")
    .trim();
}

function tokensOf(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter(Boolean),
  );
}

function parseResultExtra(parseResult: FileParseResult | undefined): {
  otherInfo?: Array<{ result?: string; raw?: string; type?: string }>;
} {
  return (parseResult ?? {}) as FileParseResult & {
    otherInfo?: Array<{ result?: string; raw?: string; type?: string }>;
  };
}

/**
 * 语言识别：优先使用 anime-file-parser 的结构化标签，再用原始文件名兜底。
 * 不使用 lookbehind，兼容较老的 iOS Safari。
 */
export function detectSubtitleLanguage(
  name: string,
  parseResult?: FileParseResult | null,
): { language: SubtitleLanguage; label: string } {
  let hans = false;
  let hant = false;
  let ja = false;
  let en = false;
  let ko = false;
  let zh = false;
  let multi = false;
  let other = false;

  const lower = name.toLowerCase();
  const tokens = tokensOf(lower);

  const structuredTags = parseResult?.videoSubtitle ?? [];
  for (const tag of structuredTags) {
    const value = String(tag.result ?? "");
    if (/简繁日|简繁日多语|简繁日三语/.test(value)) {
      hans = hant = ja = true;
    } else if (/简日双语|简日/.test(value)) {
      hans = ja = true;
    } else if (/繁日双语|繁日/.test(value)) {
      hant = ja = true;
    } else if (/简繁/.test(value)) {
      hans = hant = true;
    } else if (/简中|简体/.test(value)) {
      hans = true;
    } else if (/繁中|繁体|繁體/.test(value)) {
      hant = true;
    } else if (/中文/.test(value)) {
      zh = true;
    } else if (/日语/.test(value)) {
      ja = true;
    } else if (/英语/.test(value)) {
      en = true;
    } else if (/韩语/.test(value)) {
      ko = true;
    } else if (/多语/.test(value)) {
      multi = true;
    }
  }

  // 中文关键词：最长优先，避免“简繁日”被“简”抢先匹配。
  if (/简繁日|简繁日多语|简繁日三语/.test(lower)) {
    hans = hant = ja = true;
  } else if (/简繁|简繁双语/.test(lower)) {
    hans = hant = true;
  } else if (/简日|简日双语/.test(lower)) {
    hans = ja = true;
  } else if (/繁日|繁日双语|繁日雙語/.test(lower)) {
    hant = ja = true;
  } else {
    if (/简体|简中|简/.test(lower)) hans = true;
    if (/繁体|繁體|繁中|繁/.test(lower)) hant = true;
  }

  if (/中文|中字/.test(lower)) zh = true;
  if (/日语|日文/.test(lower)) ja = true;
  if (/英语|英文/.test(lower)) en = true;
  if (/韩语|韩文/.test(lower)) ko = true;
  if (/泰语|泰文/.test(lower)) other = true;
  if (/多语|多语言|多語言/.test(lower)) multi = true;

  // 拉丁 token
  const has = (token: string) => tokens.has(token);
  if (has("sc") || has("schs") || has("sch") || has("chs") || has("gb") || has("gbk") || has("gb2312")) {
    hans = true;
  }
  if (has("tc") || has("tch") || has("cht") || has("big5")) {
    hant = true;
  }
  if (has("ch") || has("cn")) hans = true;
  if (has("tw") || has("hk")) hant = true;
  if (has("zh")) zh = true;
  if (has("chi") || has("zho") || has("chinese")) zh = true;
  if (has("jpn") || has("jp") || has("jap") || has("japanese")) ja = true;
  if (has("eng") || has("en") || has("english")) en = true;
  if (has("kor") || has("kr") || has("korean")) ko = true;
  if (has("multi") || has("multisub") || has("multilang")) multi = true;

  if (has("hans") && has("zh")) hans = true;
  if (has("hant") && has("zh")) hant = true;

  if (has("jpsc") || has("scjp") || has("jpchs") || has("chsjp")) {
    hans = true;
    ja = true;
  }
  if (has("jstc") || has("tcjp") || has("jpcht") || has("chtjp")) {
    hant = true;
    ja = true;
  }
  if (has("chs") && has("jpn")) {
    hans = true;
    ja = true;
  }
  if (has("cht") && has("jpn")) {
    hant = true;
    ja = true;
  }
  if (has("chs") && has("cht")) {
    hans = true;
    hant = true;
  }
  if (hans && hant && (has("jpn") || has("jp") || ja)) {
    ja = true;
  }

  if (multi && !hans && !hant && !ja && !zh) {
    hans = hant = ja = true;
  }
  if (/双语/.test(lower) && !hans && !hant && !ja) {
    zh = true;
  }

  let language: SubtitleLanguage;
  if (hans && hant && ja) language = "zh-Hans-Hant-JP";
  else if (hans && hant) language = "zh-Hans-Hant";
  else if (hans && ja) language = "zh-Hans-JP";
  else if (hant && ja) language = "zh-Hant-JP";
  else if (hans) language = "zh-Hans";
  else if (hant) language = "zh-Hant";
  else if (zh) language = "zh";
  else if (ja) language = "ja";
  else if (en) language = "en";
  else if (ko) language = "ko";
  else if (other) language = "other";
  else language = "other";

  return { language, label: LANGUAGE_LABELS[language] };
}

function isPseudoGroup(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (QUALITY_SOURCE_PATTERN.test(value)) return true;
  const language = detectSubtitleLanguage(value).language;
  if (language !== "other") return true;
  if (/^(sub|subs|fonts?|staff|raws?)$/i.test(value)) return true;
  return false;
}

export function extractGroupKeys(parseResult: FileParseResult | undefined): string[] {
  return extractGroups(parseResult).map((group) => group.key);
}

function extractGroups(
  parseResult: FileParseResult | undefined,
): Array<{ key: string; name: string }> {
  const groups = parseResult?.groups ?? [];
  const result: Array<{ key: string; name: string }> = [];
  for (const group of groups) {
    const candidates = [group.result, group.raw].filter(Boolean) as string[];
    for (const candidate of candidates) {
      if (isPseudoGroup(candidate)) continue;
      const key = normalizeKey(candidate);
      if (key && !result.some((item) => item.key === key)) {
        result.push({ key, name: group.result || candidate });
      }
    }
  }
  return result;
}

export function extractVersion(name: string): string | undefined {
  const match = name.match(/(?:^|[._\s-])v(\d+)(?:[._\s-]|$)/i);
  return match ? `v${match[1]}` : undefined;
}

export function isSpecialFile(
  name: string,
  parseResult?: FileParseResult | null,
): boolean {
  const otherInfo = parseResultExtra(parseResult ?? undefined).otherInfo;
  if (otherInfo?.length) {
    for (const info of otherInfo) {
      if (/^(sp|ova|oad|ncop|nced)/i.test(String(info.result ?? ""))) return true;
    }
  }
  return SPECIAL_TOKEN_PATTERN.test(name);
}

function isDisplayTag(value: string): boolean {
  if (!value.trim()) return true;
  if (QUALITY_SOURCE_PATTERN.test(value)) return true;
  return detectSubtitleLanguage(value).language !== "other";
}

/**
 * 去掉组名/分辨率/语言标签，得到适合放在副标题里的短名。
 */
export function cleanSubtitleDisplayName(name: string): string {
  const withoutExt = name.replace(/\.[^.]+$/, "");
  let firstBracket = true;
  let value = withoutExt
    .replace(/\[([^\]]*)\]/g, (match, inner: string) => {
      if (firstBracket) {
        firstBracket = false;
        return " ";
      }
      return isDisplayTag(inner) ? " " : match;
    })
    .replace(/【([^】]*)】/g, (match, inner: string) => {
      if (firstBracket) {
        firstBracket = false;
        return " ";
      }
      return isDisplayTag(inner) ? " " : match;
    })
    .replace(/\(([^)]*)\)/g, (match, inner: string) =>
      isDisplayTag(inner) ? " " : match,
    )
    .replace(
      /\b(sc|schs|sch|chs|tc|tch|cht|big5|gb|gbk|jpn|jp|jap|eng|en|chi|zho|zh|hans|hant|ass|ssa|srt|vtt|1080p|720p|480p|2160p|4k|webrip|bdrip|hevc|x26[45]|aac|flac|v[23])\b/gi,
      " ",
    )
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!value) value = withoutExt.replace(/\s+/g, " ").trim();
  return value || name;
}

function episodeEquals(a: string | undefined, b: string | undefined): boolean {
  if (a == null || a === "") return b == null || b === "";
  return String(a) === String(b);
}

export function isTrackForVideo(
  track: SubtitleTrack,
  video: AnimeFileItem,
  options: { singleEpisode: boolean; showAll?: boolean },
): boolean {
  if (track.source === "local") return true;
  if (options.showAll) return true;

  const videoSpecial = isSpecialFile(video.name, video.parseResult);
  if (track.isSpecial && !videoSpecial) return false;

  const trackEpisode = track.episode;
  const videoEpisode = video.parseResult?.episode;

  if (episodeEquals(trackEpisode, videoEpisode)) return true;
  if (trackEpisode == null && videoEpisode != null && options.singleEpisode) {
    return true;
  }
  return false;
}

function hasCommonGroup(track: SubtitleTrack, video: AnimeFileItem): boolean {
  const videoKeys = extractGroupKeys(video.parseResult);
  if (!videoKeys.length || !track.groupKey) return false;
  const trackKeys = track.groupKeys?.length ? track.groupKeys : [track.groupKey];
  return trackKeys.some((key) => videoKeys.includes(key));
}

function languageScore(
  language: SubtitleLanguage,
  preference: SubtitlePreference["language"],
): number {
  if (preference === "auto") {
    switch (language) {
      case "zh-Hans":
        return 100;
      case "zh-Hans-JP":
        return 90;
      case "zh-Hans-Hant-JP":
        return 80;
      case "zh":
        return 50;
      case "zh-Hant":
        return 40;
      case "zh-Hant-JP":
        return 35;
      case "zh-Hans-Hant":
        return 70;
      default:
        return 10;
    }
  }

  if (preference === "bilingual") {
    switch (language) {
      case "zh-Hans-JP":
      case "zh-Hant-JP":
        return 100;
      case "zh-Hans-Hant-JP":
        return 95;
      case "zh-Hans":
        return 70;
      case "zh-Hant":
        return 65;
      case "zh-Hans-Hant":
        return 75;
      case "zh":
        return 40;
      default:
        return 5;
    }
  }

  if (preference === "multi") {
    switch (language) {
      case "zh-Hans-Hant-JP":
        return 100;
      case "zh-Hans-JP":
      case "zh-Hant-JP":
        return 90;
      case "zh-Hans":
      case "zh-Hant":
        return 60;
      case "zh-Hans-Hant":
        return 80;
      case "zh":
        return 40;
      default:
        return 5;
    }
  }

  if (language === preference) return 100;

  if (preference === "zh-Hans") {
    switch (language) {
      case "zh-Hans-JP":
        return 90;
      case "zh-Hans-Hant":
        return 85;
      case "zh-Hans-Hant-JP":
        return 80;
      case "zh":
        return 50;
      case "zh-Hant":
        return 30;
      case "zh-Hant-JP":
        return 25;
      default:
        return 5;
    }
  }

  if (preference === "zh-Hant") {
    switch (language) {
      case "zh-Hant-JP":
        return 90;
      case "zh-Hans-Hant":
        return 85;
      case "zh-Hans-Hant-JP":
        return 80;
      case "zh":
        return 50;
      case "zh-Hans":
        return 30;
      case "zh-Hans-JP":
        return 25;
      default:
        return 5;
    }
  }

  if (preference === "zh-Hans-JP") {
    switch (language) {
      case "zh-Hans":
        return 80;
      case "zh-Hans-Hant-JP":
        return 90;
      case "zh-Hans-Hant":
        return 70;
      case "zh":
        return 40;
      default:
        return 5;
    }
  }

  if (preference === "zh-Hant-JP") {
    switch (language) {
      case "zh-Hant":
        return 80;
      case "zh-Hans-Hant-JP":
        return 90;
      case "zh-Hans-Hant":
        return 70;
      case "zh":
        return 40;
      default:
        return 5;
    }
  }

  if (preference === "zh-Hans-Hant") {
    switch (language) {
      case "zh-Hans":
      case "zh-Hant":
        return 80;
      case "zh-Hans-Hant-JP":
        return 90;
      case "zh":
        return 40;
      default:
        return 5;
    }
  }

  if (preference === "zh-Hans-Hant-JP") {
    switch (language) {
      case "zh-Hans-Hant":
      case "zh-Hans-JP":
      case "zh-Hant-JP":
        return 80;
      case "zh":
        return 40;
      default:
        return 5;
    }
  }

  if (preference === "zh") {
    switch (language) {
      case "zh-Hans":
      case "zh-Hant":
        return 85;
      case "zh-Hans-Hant":
        return 90;
      case "zh-Hans-JP":
      case "zh-Hant-JP":
        return 60;
      case "zh-Hans-Hant-JP":
        return 55;
      default:
        return 10;
    }
  }

  // ja / en / ko / other
  return language === "zh" ? 10 : 0;
}

export function scoreSubtitleTrack(
  track: SubtitleTrack,
  video: AnimeFileItem,
  preference: SubtitlePreference,
  preferredGroup?: string | null,
): number {
  let score = languageScore(track.language, preference.language);
  if (hasCommonGroup(track, video)) score += 50;

  const videoTitleKey = normalizeKey(video.parseResult?.animeTitle);
  if (track.animeTitleKey && videoTitleKey && track.animeTitleKey === videoTitleKey) {
    score += 20;
  }

  score += FORMAT_RANK[track.format];
  if (track.version) score += 2;
  const videoVersion = extractVersion(video.name);
  if (track.version && videoVersion && track.version === videoVersion) score += 5;
  if (track.episodeUncertain) score -= 10;
  if (track.isSpecial && !isSpecialFile(video.name, video.parseResult)) score -= 1000;

  if (preferredGroup) {
    const trackKeys = track.groupKeys?.length
      ? track.groupKeys
      : [track.groupKey];
    if (trackKeys.filter(Boolean).includes(preferredGroup)) score += 40;
  }

  return score;
}

export function buildSubtitleTracks(
  files: AnimeFileItem[],
  video: AnimeFileItem | null,
  preference: SubtitlePreference,
  options: { singleEpisode: boolean },
): SubtitleTrack[] {
  const tracks: SubtitleTrack[] = [];

  files.forEach((file, index) => {
    if (file.type !== "file") return;
    if (file.parseResult?.extensionName?.type !== "subtitle") return;

    const name = file.name;
    const parseResult = file.parseResult;
    const language = detectSubtitleLanguage(name, parseResult);
    const format = formatFromFile(file);
    const groups = extractGroups(parseResult);
    const groupKeys = groups.map((group) => group.key);
    const track: SubtitleTrack = {
      id: `external:${index}`,
      source: "external",
      name,
      displayName: cleanSubtitleDisplayName(name),
      language: language.language,
      languageLabel: language.label,
      format,
      version: extractVersion(name),
      group: groups[0]?.name ?? null,
      groupKey: groupKeys[0] ?? null,
      groupKeys,
      animeTitleKey: normalizeKey(parseResult?.animeTitle) || null,
      episode: parseResult?.episode,
      episodeUncertain: parseResult?.episodeUncertain,
      isSpecial: isSpecialFile(name, parseResult),
      fileIndex: index,
    };

    if (video) {
      track.matchesCurrentEpisode = isTrackForVideo(track, video, {
        singleEpisode: options.singleEpisode,
      });
      track.sameGroup = hasCommonGroup(track, video);
      track.score = scoreSubtitleTrack(track, video, preference);
    }

    tracks.push(track);
  });

  tracks.sort((a, b) => {
    if (!!b.matchesCurrentEpisode !== !!a.matchesCurrentEpisode) {
      return b.matchesCurrentEpisode ? 1 : -1;
    }
    if (!!b.sameGroup !== !!a.sameGroup) return b.sameGroup ? 1 : -1;
    const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const formatDiff = FORMAT_RANK[b.format] - FORMAT_RANK[a.format];
    if (formatDiff !== 0) return formatDiff;
    return a.name.localeCompare(b.name, "zh-CN");
  });

  return tracks;
}

export function selectAutoSubtitle(input: {
  video: AnimeFileItem;
  tracks: SubtitleTrack[];
  preference: SubtitlePreference;
  preferredGroup?: string | null;
  singleEpisode: boolean;
}): SubtitleAutoSelection {
  const candidates = input.tracks.filter((track) =>
    isTrackForVideo(track, input.video, { singleEpisode: input.singleEpisode }),
  );

  if (!candidates.length) {
    return { track: null, reason: "本话无可用字幕", alternatives: [] };
  }

  const scored = candidates
    .map((track) => ({
      track,
      score: scoreSubtitleTrack(
        track,
        input.video,
        input.preference,
        input.preferredGroup,
      ),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (!!b.track.sameGroup !== !!a.track.sameGroup) {
        return b.track.sameGroup ? 1 : -1;
      }
      const formatDiff = FORMAT_RANK[b.track.format] - FORMAT_RANK[a.track.format];
      if (formatDiff !== 0) return formatDiff;
      return a.track.name.localeCompare(b.track.name, "zh-CN");
    });

  const best = scored[0].track;
  const alternatives = scored.slice(1).map((item) => item.track);
  const label = best.languageLabel;
  let reason: string;
  if (scored.length === 1) reason = `唯一候选 · ${label}`;
  else if (best.sameGroup) reason = `同组 · ${label}`;
  else if (best.group) reason = `不同组 · ${label}`;
  else reason = `最佳匹配 · ${label}`;

  return { track: best, reason, alternatives };
}
