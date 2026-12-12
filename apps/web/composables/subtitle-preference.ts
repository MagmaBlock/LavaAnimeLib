import type {
  SubtitleLanguage,
  SubtitlePreference,
  SubtitlePreferenceLanguage,
} from "./subtitle-types";

export const SUBTITLE_PREFERENCE_LIMIT = 200;

export function createDefaultSubtitlePreference(): SubtitlePreference {
  return {
    version: 1,
    language: "auto",
    enabledByAnime: {},
    groupByAnime: {},
  };
}

function capRecord<T>(
  record: Record<string, T>,
  limit = SUBTITLE_PREFERENCE_LIMIT,
): Record<string, T> {
  const keys = Object.keys(record);
  if (keys.length <= limit) return record;
  const next: Record<string, T> = {};
  for (const key of keys.slice(keys.length - limit)) {
    next[key] = record[key];
  }
  return next;
}

export function getEnabledPreference(
  preference: SubtitlePreference,
  laID: number | string,
): boolean {
  return preference.enabledByAnime[String(laID)] ?? true;
}

export function getGroupPreference(
  preference: SubtitlePreference,
  laID: number | string,
): string | null {
  return preference.groupByAnime[String(laID)] ?? null;
}

export function setEnabledPreference(
  preference: SubtitlePreference,
  laID: number | string,
  enabled: boolean,
): SubtitlePreference {
  return {
    ...preference,
    enabledByAnime: capRecord({
      ...preference.enabledByAnime,
      [String(laID)]: enabled,
    }),
  };
}

export function setGroupPreference(
  preference: SubtitlePreference,
  laID: number | string,
  groupKey: string | null,
): SubtitlePreference {
  const next = { ...preference.groupByAnime };
  if (groupKey) next[String(laID)] = groupKey;
  else delete next[String(laID)];
  return {
    ...preference,
    groupByAnime: capRecord(next),
  };
}

export function setLanguagePreference(
  preference: SubtitlePreference,
  language: SubtitlePreferenceLanguage,
): SubtitlePreference {
  return { ...preference, language };
}

export function clearAnimePreference(
  preference: SubtitlePreference,
  laID: number | string,
): SubtitlePreference {
  const enabledByAnime = { ...preference.enabledByAnime };
  const groupByAnime = { ...preference.groupByAnime };
  delete enabledByAnime[String(laID)];
  delete groupByAnime[String(laID)];
  return {
    ...preference,
    enabledByAnime,
    groupByAnime,
  };
}

/** 手动选择字幕后，语言偏好取该字幕的语言；模糊语言保持 auto。 */
export function languagePreferenceFromTrack(
  language: SubtitleLanguage,
): SubtitlePreferenceLanguage {
  if (language === "other") return "auto";
  return language;
}
