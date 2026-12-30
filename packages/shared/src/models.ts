export interface AnimeItem {
  id: number;
  year: string;
  type: string;
  name: string;
  views: number;
  bgmid: string | null;
  nsfw: number;
  title: string | null;
  deleted: number;
  poster: string | null;
}

export interface UserData {
  avatar?: string;
  permission?: {
    admin?: boolean;
    invite?: boolean;
    /** 白名单用户单独覆盖的月度额度；缺省沿用全局 monthlyQuota */
    inviteQuota?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface UserSettings {
  [key: string]: unknown;
}

export interface UserInfo {
  id: number;
  email: string;
  /** 0 未验证 / 1 已验证；老用户默认 0，不影响任何原有功能 */
  email_verified: number;
  email_verified_at: string | null;
  name: string;
  create_time: string | null;
  data: UserData | null;
  settings: UserSettings | null;
}

export interface UserRow {
  id: number;
  email: string;
  name: string;
  password: string;
  email_verified: number;
  email_verified_at: Date | null;
  create_time: Date | null;
  data: string | null;
  settings: string | null;
}

export interface BangumiData {
  bgmid: number;
  relations_anime: string | null;
  subjects: string | null;
  characters: string | null;
  update_time: string | null;
}

export interface FollowItem {
  user_id: number;
  anime_id: number;
  status: number;
  edit_time: string | null;
}

export interface ViewHistoryItem {
  id: number;
  userID: number;
  animeID: number;
  fileName: string | null;
  episode: string | null;
  currentTime: number | null;
  totalTime: number | null;
  userIP: string | null;
  watchMethod: string | null;
  lastReportTime: string | null;
  useDrive: string | null;
}

export interface EndpointInfo {
  id: number;
  name: string;
  priority: number;
  banNSFW: boolean;
  disableDownload: boolean;
}

export interface DriveInfo {
  id: string;
  name: string;
  description: string;
  banNSFW: boolean;
  endpoints: EndpointInfo[];
}

export interface AlistDriveConfig {
  host: string;
  path: string;
  password: string;
  token?: string;
  signExpireHours?: number;
}

export type DriveConfig = AlistDriveConfig;

export type DriveConfigOverride = Partial<AlistDriveConfig>;

export interface DriveRecord {
  id: string;
  name: string;
  description: string;
  type: string;
  config: DriveConfig;
  banNSFW: boolean;
  enabled: boolean;
  isDefault: boolean;
  /** 是否参与番剧库识别与覆盖判定（测试/归档节点应设为 false） */
  librarySync: boolean;
  sortOrder: number;
  createdAt: string | Date | null;
  updatedAt: string | Date | null;
}

export interface DriveListResult {
  default: string;
  list: DriveInfo[];
}

export interface EndpointRecord {
  id: number;
  driveId: string;
  name: string;
  configOverride: DriveConfigOverride | null;
  priority: number;
  enabled: boolean;
  banNSFW: boolean;
  disableDownload: boolean;
}

export interface FileIndexItem {
  id: number;
  driveId: string;
  animeId: number | null;
  path: string;
  name: string;
  size: number;
  type: string;
  deleted: number;
  modified: string | null;
  sign: string | null;
  indexedAt: string;
}

export interface FileIndexStats {
  totalFiles: number;
  totalDirs: number;
  deletedFiles: number;
  lastIndexedAt: string | null;
}

export interface FileIndexListData {
  items: FileIndexItem[];
  total: number;
}

export interface FileDriveSource {
  driveId: string;
  driveName: string;
  path: string;
}

export interface AggregatedFileItem {
  name: string;
  size: number;
  type: string;
  modified: string | null;
  drives: FileDriveSource[];
}

export interface FileParseResult {
  animeTitle: string;
  animeYear: number | null;
  episode?: string;
  /** 双编号无法判断属于哪种编号方式时置 true；episode 为按单编号规则的兜底值。 */
  episodeUncertain?: boolean;
  extensionName: {
    result: string;
    type: string;
    raw: string;
    trueName: string;
  };
  fileName: string;
  groups: Array<{
    result: string;
    raw: string;
    type: string;
  }>;
  noBrowser?: boolean;
  videoSource?: Array<{
    result: string;
    raw: string;
    type: string;
  }>;
  videoQuality?: Array<{
    result: string;
    raw: string;
    type: string;
  }>;
  videoSubtitle?: Array<{
    result: string;
    raw: string;
    type: string;
  }>;
}

export type FileProbeStatus = "ok" | "partial" | "unsupported" | "failed";

export interface VideoTrackInfo {
  codec: string;
  codecString: string;
  profile: string | null;
  bitDepth: number | null;
  width: number | null;
  height: number | null;
}

export interface AudioTrackInfo {
  codec: string;
  codecString: string;
  channels: number | null;
  language: string | null;
  default: boolean;
}

export interface SubtitleTrackInfo {
  codec: string;
  codecString: string | null;
  language: string | null;
  default: boolean;
  title: string | null;
}

export interface FileProbeMeta {
  driveId: string;
  path: string;
  size: number;
  modified: string | null;
  container: string | null;
  durationMs: number | null;
  video: VideoTrackInfo | null;
  audio: AudioTrackInfo[];
  subtitles: SubtitleTrackInfo[];
  status: FileProbeStatus;
  engine: string;
  engineVersion: string;
  error: string | null;
  probedAt: string;
}

export type FileProbeAdminStatus = FileProbeStatus | "unprobed";

export interface FileProbeAdminSettings {
  autoProbeOnSync: boolean;
  dripEnabled: boolean;
  dripIntervalMinutes: number;
  dripBatchSize: number;
}

export interface FileProbeCodecCount {
  codec: string;
  count: number;
}

export interface FileProbeDripStatus {
  enabled: boolean;
  intervalMinutes: number;
  batchSize: number;
  running: boolean;
  lastRunAt: string | null;
  lastRunProcessed: number;
  lastRunSuccess: number;
  lastRunFailed: number;
}

export interface FileProbeAdminSummary {
  totalVideos: number;
  statusCounts: Record<FileProbeAdminStatus, number>;
  videoCodecs: FileProbeCodecCount[];
  audioCodecs: FileProbeCodecCount[];
  drip: FileProbeDripStatus;
}

export interface FileProbeAdminItem {
  id: number;
  driveId: string;
  driveName: string;
  path: string;
  name: string;
  size: number;
  modified: string | null;
  status: FileProbeAdminStatus;
  container: string | null;
  videoSummary: string | null;
  audioSummary: string | null;
  subtitleSummary: string | null;
  probedAt: string | null;
  error: string | null;
}

export interface FileProbeAdminListData {
  items: FileProbeAdminItem[];
  total: number;
}

export interface FileProbeBatchRefreshResult {
  requested: number;
  processed: number;
  succeeded: number;
  failed: number;
}

export interface AnimeFileItem extends AggregatedFileItem {
  url?: string;
  probeMeta?: FileProbeMeta | null;
  driver?: string;
  thumbnail?: string;
  updated?: string;
  parseResult: FileParseResult;
  animeTitle: string;
  animeYear: number | null;
  episode?: string;
  extensionName: FileParseResult["extensionName"];
  fileName: string;
  groups: FileParseResult["groups"];
  noBrowser?: boolean;
  videoSource?: FileParseResult["videoSource"];
  videoQuality?: FileParseResult["videoQuality"];
  videoSubtitle?: FileParseResult["videoSubtitle"];
}

// ========== 实时在线（presence） ==========

export type PresenceStatus = "playing" | "paused" | "browsing";

export interface PresencePlaybackInfo {
  animeId: number;
  title: string;
  poster: string | null;
  episode: string | null;
  /** 秒 */
  currentTime: number | null;
  /** 秒 */
  duration: number | null;
  playing: boolean;
}

export interface PresenceUserItem {
  userId: number;
  name: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  status: PresenceStatus;
  sessionCount: number;
  deviceCount: number;
  lastSeenAt: string;
  /** 服务端映射的固定中文页面名，例如「番剧索引」 */
  pageLabel: string;
  playback: PresencePlaybackInfo | null;
}

export interface PresencePoint {
  recordedAt: string;
  total: number;
  users: number;
  guests: number;
  playing: number;
  animes: number;
}

export interface PresencePeak {
  total: number;
  users: number;
  guests: number;
  playing: number;
  recordedAt: string;
}

export interface PresenceSummary {
  total: number;
  users: number;
  guests: number;
  playing: number;
  animeCount: number;
  sessions: number;
  generatedAt: string;
  ttlSeconds: number;
  peak24h: PresencePeak | null;
  allTimePeak: PresencePeak | null;
}

export interface PresenceUserListData {
  generatedAt: string;
  total: number;
  items: PresenceUserItem[];
}

export interface PresenceHistoryData {
  points: PresencePoint[];
  peak24h: PresencePeak | null;
  allTimePeak: PresencePeak | null;
}

/** 弹幕模式：0 滚动 / 1 顶部 / 2 底部（与 artplayer-plugin-danmuku 一致） */
export type DanmakuMode = 0 | 1 | 2;

export interface DanmakuComment {
  /** 相对视频开头的出现时间（秒） */
  time: number;
  mode: DanmakuMode;
  /** #rrggbb */
  color: string;
  text: string;
}

export type DanmakuUpstreamMode = "official" | "self_hosted";
export type DanmakuAuthMode = "signature" | "none";

/** 后台弹幕源设置视图：永不包含 appSecret / tokenSecret 明文 */
export interface DanmakuSettingsView {
  enabled: boolean;
  baseUrl: string;
  appId: string;
  hasAppSecret: boolean;
  chConvert: DanmakuMode;
  cacheTtlMinutes: number;
  /** 自建 danmu_api 允许的渠道白名单；空数组代表不限制（全部渠道） */
  allowedSources: string[];
  configured: boolean;
  upstreamMode: DanmakuUpstreamMode;
  authMode: DanmakuAuthMode;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
}

export interface DanmakuSettingsInput {
  enabled?: boolean;
  baseUrl?: string;
  appId?: string;
  appSecret?: string;
  clearAppSecret?: boolean;
  chConvert?: DanmakuMode;
  cacheTtlMinutes?: number;
  /** 自建 danmu_api 渠道白名单；传空数组表示全部渠道 */
  allowedSources?: string[];
}

export interface DanmakuTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  upstreamMode?: DanmakuUpstreamMode;
  /** 仅当使用已保存配置测试并写回 lastTest* 时返回 */
  lastTestAt?: string;
}

export type DanmakuUnavailableReason =
  | "not_configured"
  | "disabled"
  | "no_bangumi"
  | "not_matched"
  | "episode_not_found"
  | "rate_limited"
  | "upstream_error";

export interface DanmakuPoolRef {
  animeId: string;
  animeTitle: string;
  /** 上游渠道标识（如 bilibili / bahamut / migu），无渠道信息时为空 */
  source?: string | null;
  episodeId: string;
  episodeNumber: string;
  episodeTitle: string;
  token: string;
}

export interface DanmakuMatchResult {
  configured: boolean;
  enabled: boolean;
  available: boolean;
  reason?: DanmakuUnavailableReason;
  errorMessage?: string;
  bgmID: number | null;
  pool?: DanmakuPoolRef;
}

export interface DanmakuPoolCandidate {
  animeId: string;
  /** 上游原始标题（含年份/来源后缀） */
  animeTitle: string;
  /** 解析后的干净标题 */
  title: string;
  year: number | null;
  source: string | null;
  typeDescription: string | null;
  imageUrl: string | null;
  episodeCount: number | null;
  bgmSubjectId: number | null;
  matched: boolean;
  score: number;
}

export interface DanmakuPoolListResult {
  configured: boolean;
  enabled: boolean;
  bgmID: number | null;
  keyword?: string;
  suggestedAnimeId: string | null;
  matchedAnimeId: string | null;
  pools: DanmakuPoolCandidate[];
}

export interface DanmakuPoolEpisode {
  episodeId: string;
  episodeNumber: string;
  episodeTitle: string;
  token: string;
}

export interface DanmakuPoolEpisodesResult {
  animeId: string;
  animeTitle: string;
  matchedEpisodeId: string | null;
  episodes: DanmakuPoolEpisode[];
}

export interface DanmakuCommentResult {
  episodeId: string;
  count: number;
  comments: DanmakuComment[];
}
