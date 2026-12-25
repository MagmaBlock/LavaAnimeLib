export type VotePollStatus = "draft" | "open" | "closed";

export type VotePhase = "upcoming" | "open" | "closed";

export type VoteSortMode = "airDate" | "votes";

export const VOTE_SEASON_MONTHS = [1, 4, 7, 10] as const;

export const VOTE_MAX_REMARK_LENGTH = 500;
export const VOTE_DEFAULT_MAX_VOTES = 10;
export const VOTE_DEFAULT_PLANNED_COUNT = 30;
export const VOTE_MAX_SELECTABLE_LIMIT = 50;
export const VOTE_BANNER_POSTER_LIMIT = 12;
export const VOTE_HOME_UPCOMING_WINDOW_DAYS = 14;
export const VOTE_EARLY_PREMIERE_WINDOW_DAYS = 14;

const SEASON_NAMES: Record<number, string> = {
  1: "冬季",
  4: "春季",
  7: "夏季",
  10: "秋季",
};

export function normalizeSeasonMonth(month: number): number {
  const normalized = Number.isFinite(month)
    ? Math.min(Math.max(Math.floor(month), 1), 12)
    : 1;
  return Math.floor((normalized - 1) / 3) * 3 + 1;
}

export function seasonNameOfMonth(month: number): string {
  return SEASON_NAMES[normalizeSeasonMonth(month)] ?? "冬季";
}

export function buildSeasonVoteTitle(year: number, month: number): string {
  const seasonMonth = normalizeSeasonMonth(month);
  return `${year}年${seasonMonth}月${seasonNameOfMonth(seasonMonth)}新番收录投票`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function getVoteEarlyPremiereRange(
  year: number,
  month: number,
  days: number = VOTE_EARLY_PREMIERE_WINDOW_DAYS
): { startDate: string; endDate: string } {
  const { startDate } = getVoteQuarterRange(year, month);
  const safeDays = Number.isFinite(days) ? Math.max(1, Math.floor(days)) : 0;
  const end = new Date(`${startDate}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() - safeDays);
  return {
    startDate: `${end.getUTCFullYear()}-${pad2(end.getUTCMonth() + 1)}-${pad2(
      end.getUTCDate()
    )}`,
    endDate: startDate,
  };
}

export function getVoteQuarterRange(
  year: number,
  month: number
): { startDate: string; endDate: string } {
  const startMonth = normalizeSeasonMonth(month);
  let endYear = year;
  let endMonth = startMonth + 3;
  if (endMonth > 12) {
    endYear += 1;
    endMonth -= 12;
  }
  return {
    startDate: `${year}-${pad2(startMonth)}-01`,
    endDate: `${endYear}-${pad2(endMonth)}-01`,
  };
}

function toTimestamp(value: Date | string | number): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  return new Date(value).getTime();
}

export interface VotePhaseInput {
  status: VotePollStatus;
  startTime: Date | string | number;
  endTime: Date | string | number;
}

export function resolveVotePhase(
  poll: VotePhaseInput,
  now: number = Date.now()
): VotePhase {
  if (poll.status === "closed") return "closed";
  if (poll.status !== "open") return "upcoming";
  const end = toTimestamp(poll.endTime);
  if (Number.isFinite(end) && now >= end) return "closed";
  const start = toTimestamp(poll.startTime);
  if (Number.isFinite(start) && now < start) return "upcoming";
  return "open";
}

export function canExposeVoteCounts(poll: {
  phase: VotePhase;
  showLiveVotes: boolean;
}): boolean {
  return poll.phase === "closed" || poll.showLiveVotes;
}

export interface VoteDefaultSortInput {
  phase: VotePhase;
  showLiveVotes: boolean;
  /** 管理员草稿预览态：按开放投票态模拟默认排序。 */
  isPreview?: boolean;
}

/**
 * 前台默认排序：
 * - 截止态固定按最终票数从高到低排行；
 * - 开放态与草稿预览态在公开实时票数（showLiveVotes）时默认按票数从高到低；
 * - 未公开实时票数时回退按开播日期，避免泄露票数信息或出现无意义的票数排序。
 */
export function resolveDefaultVoteSortMode(
  input: VoteDefaultSortInput
): VoteSortMode {
  if (input.phase === "closed") return "votes";
  if (!input.showLiveVotes) return "airDate";
  if (input.isPreview || input.phase === "open") return "votes";
  return "airDate";
}

export function isVoteOpen(
  poll: VotePhaseInput,
  now: number = Date.now()
): boolean {
  if (poll.status !== "open") return false;
  const start = toTimestamp(poll.startTime);
  const end = toTimestamp(poll.endTime);
  return Number.isFinite(start) && Number.isFinite(end) && now >= start && now < end;
}

export function formatVoteRemaining(
  endTime: Date | string | number,
  now: number = Date.now()
): string {
  const end = toTimestamp(endTime);
  if (!Number.isFinite(end)) return "已截止";
  const diff = end - now;
  if (diff <= 0) return "已截止";
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff >= day) return `剩 ${Math.ceil(diff / day)} 天`;
  if (diff >= hour) return `剩 ${Math.ceil(diff / hour)} 小时`;
  if (diff >= minute) return `剩 ${Math.ceil(diff / minute)} 分钟`;
  return "不足 1 分钟";
}

export function shouldShowVoteOnHome(
  poll: {
    phase: VotePhase;
    showOnHome: boolean;
    startTime: Date | string | number;
  },
  now: number = Date.now()
): boolean {
  if (!poll.showOnHome) return false;
  if (poll.phase === "open") return true;
  if (poll.phase !== "upcoming") return false;
  const start = toTimestamp(poll.startTime);
  if (!Number.isFinite(start)) return false;
  const windowMs = VOTE_HOME_UPCOMING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return start - now <= windowMs && start - now >= 0;
}

export interface VoteGuideLink {
  title: string;
  url: string;
}

export interface VotePoll {
  id: number;
  title: string;
  seasonYear: number;
  seasonMonth: number;
  description: string;
  guideLinks: VoteGuideLink[];
  maxVotes: number;
  plannedCount: number | null;
  startTime: string;
  endTime: string;
  status: VotePollStatus;
  showOnHome: boolean;
  showOnIndex: boolean;
  showLiveVotes: boolean;
  createdBy?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface VotePollWithPhase extends VotePoll {
  phase: VotePhase;
}

export interface VoteActivePoll {
  id: number;
  title: string;
  seasonYear: number;
  seasonMonth: number;
  phase: VotePhase;
  startTime: string;
  endTime: string;
  maxVotes: number;
  plannedCount: number | null;
  totalVoters: number | null;
  optionCount: number;
  userVotedCount: number;
  showOnHome: boolean;
  showOnIndex: boolean;
  showLiveVotes: boolean;
  posters: string[];
}

export interface VotePollListItem {
  id: number;
  title: string;
  seasonYear: number;
  seasonMonth: number;
  phase: VotePhase;
  status: VotePollStatus;
  startTime: string;
  endTime: string;
  maxVotes: number;
  plannedCount: number | null;
  optionCount: number;
  totalVoters: number | null;
  showLiveVotes: boolean;
}

export interface VoteOption {
  id: number;
  /** 自定义作品没有 Bangumi ID。 */
  bgmid: number | null;
  title: string;
  originalTitle: string | null;
  poster: string | null;
  airDate: string | null;
  tags: string[];
  summary: string;
  platform: string | null;
  /** 管理员补充说明，公开页面可见。 */
  adminNote: string;
  sortOrder: number;
  voteCount: number | null;
}

export interface VotePollDetailData {
  poll: VotePollWithPhase;
  options: VoteOption[];
  totalVoters: number | null;
  showLiveVotes: boolean;
  myOptionIds: number[];
  myRemark: string;
  /** 仅管理员以 preview=1 打开草稿期次时为 true。 */
  isPreview?: boolean;
}

export interface VoteSubmitResult {
  myOptionIds: number[];
  myRemark: string;
  totalVoters: number | null;
  voteCounts: Record<number, number> | null;
  showLiveVotes: boolean;
}

export interface AdminVotePollSummary extends VotePollWithPhase {
  optionCount: number;
  visibleOptionCount: number;
  totalVoters: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminVoteOption extends Omit<VoteOption, "voteCount"> {
  voteCount: number;
  hidden: boolean;
}

export interface AdminVoteBallot {
  userId: number;
  userName: string;
  avatarUrl: string | null;
  optionIds: number[];
  optionCount: number;
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminVotePollDetailData {
  poll: VotePollWithPhase;
  options: AdminVoteOption[];
  totalVoters: number;
  ballots: AdminVoteBallot[];
}

export interface AdminVoteImportResult {
  imported: number;
  updated: number;
  total: number;
  /** 本次新建条目中因非日本或非 TV/WEB 而自动预隐藏的数量。 */
  autoHidden: number;
  /** 本次从「提前开播」补查中并入的先行番数量。 */
  earlyPremiereCount: number;
  /** 本次被里番/成人向标签规则直接跳过的条目数量。 */
  skippedR18: number;
}

export interface VoteOptionLike {
  id: number;
  bgmid?: number | null;
  airDate?: string | null;
  voteCount?: number | null;
  sortOrder?: number;
}

export interface VoteFilterableOption extends VoteOptionLike {
  title: string;
  originalTitle?: string | null;
  tags?: string[];
}

export function compareVoteOptions<T extends VoteOptionLike>(
  a: T,
  b: T,
  mode: VoteSortMode
): number {
  if (mode === "votes") {
    const votes = (b.voteCount ?? 0) - (a.voteCount ?? 0);
    if (votes !== 0) return votes;
  }
  const aDate = a.airDate && a.airDate.trim() ? a.airDate : "9999-99-99";
  const bDate = b.airDate && b.airDate.trim() ? b.airDate : "9999-99-99";
  if (aDate !== bDate) return aDate < bDate ? -1 : 1;
  if (mode !== "votes") {
    const votes = (b.voteCount ?? 0) - (a.voteCount ?? 0);
    if (votes !== 0) return votes;
  }
  const order = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  if (order !== 0) return order;
  return a.id - b.id;
}

export function sortVoteOptions<T extends VoteOptionLike>(
  options: readonly T[],
  mode: VoteSortMode
): T[] {
  return [...options].sort((a, b) => compareVoteOptions(a, b, mode));
}

export function rankVoteOptions<T extends VoteOptionLike>(
  options: readonly T[]
): T[] {
  return sortVoteOptions(options, "votes");
}

export interface VoteFilterInput {
  query?: string;
  onlySelected?: boolean;
  tag?: string | null;
  selectedIds?: readonly number[];
}

export function filterVoteOptions<T extends VoteFilterableOption>(
  options: readonly T[],
  input: VoteFilterInput = {}
): T[] {
  const query = (input.query ?? "").trim().toLowerCase();
  const selected = new Set(input.selectedIds ?? []);
  return options.filter((option) => {
    if (input.onlySelected && !selected.has(option.id)) return false;
    if (input.tag && !(option.tags ?? []).includes(input.tag)) return false;
    if (query) {
      const haystack = `${option.title} ${option.originalTitle ?? ""} ${option.bgmid ?? ""} ${(option.tags ?? []).join(" ")}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export interface VoteSelectionState {
  ids: number[];
  added: boolean;
  removed: boolean;
  limitReached: boolean;
}

export function toggleVoteSelection(
  selectedIds: readonly number[],
  optionId: number,
  maxVotes: number
): VoteSelectionState {
  const ids = [...new Set(selectedIds)];
  const index = ids.indexOf(optionId);
  if (index !== -1) {
    ids.splice(index, 1);
    return { ids, added: false, removed: true, limitReached: false };
  }
  if (ids.length >= maxVotes) {
    return { ids, added: false, removed: false, limitReached: true };
  }
  ids.push(optionId);
  return { ids, added: true, removed: false, limitReached: false };
}

const VOTE_NOISE_PLATFORM_TAGS =
  /^(?:(?:tv|web|ova|oad)(?:动画|動畫)?|tva|剧场版|劇場版|动画电影|動畫電影|动态漫画|動態漫畫)$/i;
const VOTE_NOISE_SEASON_TAG =
  /^\d{4}年(?:(?:\d{1,2}月|春|夏|秋|冬)(?:季)?)?(?:新番)?$/;
const VOTE_NOISE_REGION_TAGS: Record<string, true> = {
  日本: true,
  中国: true,
  中國: true,
  国产: true,
  國產: true,
  韩国: true,
  韓國: true,
  美国: true,
  美國: true,
  欧美: true,
  歐美: true,
  英国: true,
  英國: true,
  法国: true,
  法國: true,
};

/** 判断 Bangumi 标签是否为年份、平台或地区噪音（不用于弹窗完整标签）。 */
export function isVoteNoiseTag(rawTag: string): boolean {
  const tag = rawTag.trim();
  if (!tag) return true;
  if (VOTE_NOISE_PLATFORM_TAGS.test(tag)) return true;
  if (VOTE_NOISE_SEASON_TAG.test(tag)) return true;
  if (/^\d{4}$/.test(tag)) return true;
  return Boolean(VOTE_NOISE_REGION_TAGS[tag]);
}

/** 过滤噪音标签并按原顺序去重，可限制数量；供卡片与快捷题材筛选使用。 */
export function filterVoteDisplayTags(
  tags: readonly string[],
  limit?: number
): string[] {
  if (limit !== undefined && limit <= 0) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const rawTag of tags) {
    const tag = rawTag.trim();
    if (!tag || seen.has(tag) || isVoteNoiseTag(tag)) continue;
    seen.add(tag);
    result.push(tag);
    if (limit !== undefined && result.length >= limit) break;
  }
  return result;
}

function collectVoteTags(
  options: ReadonlyArray<{ tags?: string[] }>,
  limit: number,
  accept: (tag: string) => boolean
): string[] {
  const counts = new Map<string, number>();
  for (const option of options) {
    for (const rawTag of option.tags ?? []) {
      const tag = rawTag.trim();
      if (!tag || !accept(tag)) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], "zh-CN");
    })
    .slice(0, Math.max(0, limit))
    .map(([tag]) => tag);
}

export function extractVoteTags(
  options: ReadonlyArray<{ tags?: string[] }>,
  limit = 10
): string[] {
  return collectVoteTags(options, limit, () => true);
}

/** 仅统计真正的题材/原作类型标签，过滤年份、平台与地区噪音。 */
export function extractVoteGenreTags(
  options: ReadonlyArray<{ tags?: string[] }>,
  limit = 10
): string[] {
  return collectVoteTags(options, limit, (tag) => !isVoteNoiseTag(tag));
}

export function pickBannerPosters(
  posters: ReadonlyArray<string | null | undefined>,
  limit: number = VOTE_BANNER_POSTER_LIMIT
): string[] {
  if (limit <= 0) return [];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const poster of posters) {
    if (!poster) continue;
    const value = poster.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    unique.push(value);
  }
  if (unique.length <= limit) return unique;
  if (limit === 1) return [unique[0]];
  const picked: string[] = [];
  for (let index = 0; index < limit; index += 1) {
    const sourceIndex = Math.round((index * (unique.length - 1)) / (limit - 1));
    const value = unique[sourceIndex];
    if (!picked.includes(value)) picked.push(value);
  }
  return picked.slice(0, limit);
}
