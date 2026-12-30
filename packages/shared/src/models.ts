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

export interface AnimeFileItem extends AggregatedFileItem {
  url?: string;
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

/** 弹幕模式：0 滚动 / 1 顶部 / 2 底部 */
export type DanmakuMode = 0 | 1 | 2;

export interface DanmakuComment {
  /** 相对视频开头的出现时间（秒） */
  time: number;
  mode: DanmakuMode;
  /** #rrggbb */
  color: string;
  text: string;
}

export interface DanmakuEpisode {
  /** 弹弹play 节目编号，64 位整数以字符串传输 */
  episodeId: string;
  episodeNumber: string;
  episodeTitle: string;
}

export interface DanmakuPool {
  /** 弹弹play 内部番剧 ID */
  animeId: string;
  animeTitle: string;
  imageUrl?: string | null;
  /** 由 bangumiUrl 解析出的 bgm.tv 条目 ID */
  bgmSubjectId: number | null;
  /** 是否与当前番剧的 Bangumi ID 精确匹配 */
  matched: boolean;
  /**
   * 服务端签发的弹幕池凭证，拉取弹幕时需原样带回。
   * 把校验从"重跑标题搜索"降为"校验签名 + 校验节目归属"，同时允许关键词搜索出来的手动选择。
   */
  token: string;
  episodes: DanmakuEpisode[];
}

export type DanmakuUnavailableReason =
  | "not_configured"
  | "no_bangumi"
  | "not_matched"
  | "episode_not_found"
  | "upstream_error";

export interface DanmakuMatchResult {
  /** 服务端是否配置了弹弹play 应用凭证 */
  configured: boolean;
  available: boolean;
  reason?: DanmakuUnavailableReason;
  errorMessage?: string;
  bgmID?: number;
  pool?: {
    animeId: string;
    animeTitle: string;
    episodeId: string;
    episodeNumber: string;
    episodeTitle: string;
    token: string;
  };
}

export interface DanmakuPoolListResult {
  configured: boolean;
  bgmID?: number;
  /** 自动匹配到的弹弹play 番剧 ID（标题搜索 + Bangumi ID 精确比对） */
  matchedAnimeId?: string;
  pools: DanmakuPool[];
}

export interface DanmakuCommentResult {
  episodeId: string;
  count: number;
  comments: DanmakuComment[];
}
