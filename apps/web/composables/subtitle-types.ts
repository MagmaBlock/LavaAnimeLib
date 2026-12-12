export type SubtitleLanguage =
  | "zh-Hans"
  | "zh-Hant"
  | "zh-Hans-Hant"
  | "zh-Hans-JP"
  | "zh-Hant-JP"
  | "zh-Hans-Hant-JP"
  | "zh"
  | "ja"
  | "en"
  | "ko"
  | "other";

export type SubtitleFormat = "ass" | "ssa" | "srt" | "vtt" | "unknown";

export type SubtitleSource = "external" | "local" | "embedded";

export type SubtitleStatus = "idle" | "loading" | "ready" | "error";

export type SubtitleEpisodeMatchKind =
  | "exact"
  | "offset"
  | "stem"
  | "single";

export type SubtitlePreferenceLanguage =
  | "auto"
  | "bilingual"
  | "multi"
  | SubtitleLanguage;

export interface SubtitleTrack {
  /** 稳定 id：external:<fileIndex> / local / embedded:<index> */
  id: string;
  source: SubtitleSource;
  name: string;
  /** 去掉组名、分辨率、语言标签后的展示名 */
  displayName: string;
  language: SubtitleLanguage;
  languageLabel: string;
  format: SubtitleFormat;
  /** v2 / v3 等版本号 */
  version?: string;
  group?: string | null;
  /** 归一化后的字幕组 key，用于同组判断与偏好记忆 */
  groupKey?: string | null;
  groupKeys?: string[];
  animeTitleKey?: string | null;
  episode?: string;
  episodeUncertain?: boolean;
  isSpecial?: boolean;
  /** 是否属于当前视频的集数（含剧场版兜底） */
  matchesCurrentEpisode?: boolean;
  /** 本话匹配方式：精确 / 集数偏移 / 文件名主干 / 单集兜底 */
  matchKind?: SubtitleEpisodeMatchKind | null;
  sameGroup?: boolean;
  score?: number;
  fileIndex?: number;
  content?: string;
  embeddedIndex?: number;
  codec?: string;
  default?: boolean;
}

export interface LocalSubtitle {
  name: string;
  content: string;
  /** 原扩展名，仅用于展示/调试 */
  type: string;
  format: SubtitleFormat;
}

export interface SubtitlePreference {
  version: 1;
  language: SubtitlePreferenceLanguage;
  enabledByAnime: Record<string, boolean>;
  groupByAnime: Record<string, string>;
}

export interface SubtitleAutoSelection {
  track: SubtitleTrack | null;
  reason: string;
  alternatives: SubtitleTrack[];
}

export interface SubtitleControllerState {
  tracks: SubtitleTrack[];
  activeTrackId: string | null;
  enabled: boolean;
  status: SubtitleStatus;
  error: string | null;
  offset: number;
  /** 递增后 Player 重新加载当前字幕 */
  retryToken: number;
  recommendedTrackId: string | null;
  episodeLabel: string;
  singleEpisode: boolean;
  localSubtitle: LocalSubtitle | null;
}
