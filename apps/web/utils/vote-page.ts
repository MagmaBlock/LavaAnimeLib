import { filterVoteDisplayTags, type VotePhase } from "@lavaanime/shared";

export interface VoteOptionMetaInput {
  airDate?: string | null;
  platform?: string | null;
  tags?: string[];
}

export function formatVoteAirDateShort(value: string | null | undefined): string {
  if (!value) return "开播待定";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[2]}-${match[3]}` : value;
}

export interface VoteBannerMetaInput {
  phase: VotePhase;
  userVotedCount: number;
  optionCount: number;
  maxVotes: number;
}

/** 名片入口元信息：永不出现参与人数。 */
export function buildVoteBannerMetaLabel(input: VoteBannerMetaInput): string {
  if (input.phase === "closed") return "投票已截止 · 查看排行";
  if (input.phase === "open" && input.userVotedCount > 0) {
    return `已投 ${input.userVotedCount} 部 · 截止前可修改`;
  }
  return `${input.optionCount} 部候选 · 最多选 ${input.maxVotes} 部`;
}

/** 识别详情页的预览查询参数（1 / true）。 */
export function isVotePreviewQuery(value: unknown): boolean {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "1" || raw === "true";
}

/**
 * 卡片单行元信息：开播日期 · 平台 · 去噪后的前两个题材标签。
 * 票数由卡片底部的票数分布行单独展示，元信息里绝不重复。
 */
export function buildVoteOptionMetaLine(option: VoteOptionMetaInput): string {
  const parts = [
    formatVoteAirDateShort(option.airDate),
    option.platform?.trim() ?? "",
  ].filter((part): part is string => Boolean(part));
  const tags = filterVoteDisplayTags(option.tags ?? [], 2).join(" / ");
  if (tags) parts.push(tags);
  return parts.join(" · ");
}

/** 全部候选中最高票数；全为 0 或缺失票数时返回 0，供进度条做相对刻度。 */
export function maxVoteCount(
  options: ReadonlyArray<{ voteCount?: number | null }>
): number {
  return options.reduce((max, option) => {
    const count = option.voteCount;
    return typeof count === "number" &&
      Number.isFinite(count) &&
      count > max
      ? count
      : max;
  }, 0);
}

/**
 * 票数分布条宽度：按当前候选票数 / 全次期最高票数线性缩放。
 * 全为 0 票或数据缺失时干净返回 "0%"，绝不产生 NaN；非 0 票保底 2% 可见宽度。
 */
export function resolveVoteBarWidth(
  votes: number | null | undefined,
  maxVotes: number | null | undefined
): string {
  const value =
    typeof votes === "number" && Number.isFinite(votes)
      ? Math.max(0, votes)
      : 0;
  const max =
    typeof maxVotes === "number" && Number.isFinite(maxVotes) ? maxVotes : 0;
  if (value <= 0 || max <= 0) return "0%";
  const percent = Math.min(100, (value / max) * 100);
  return `${Math.max(2, Math.round(percent * 10) / 10)}%`;
}

export interface VotePlannedCutoffInput {
  plannedCount?: number | null;
  /** 当前展示的候选数量（无筛选时为全部候选）。 */
  optionCount: number;
  /** 搜索词、标签或「只看已选」任一筛选生效时为 true。 */
  filterActive?: boolean;
  /** 当前是否按票数从高到低展示（截止态固定为 true）。 */
  rankedByVotes: boolean;
}

/**
 * 前 N 名预计收录参考线插入条件：
 * 无筛选 + 按票数排序 + 配置了有效的 plannedCount + 参考线下方仍有候选。
 */
export function shouldShowVotePlannedCutoff(
  input: VotePlannedCutoffInput
): boolean {
  const planned = input.plannedCount;
  if (
    typeof planned !== "number" ||
    !Number.isInteger(planned) ||
    planned <= 0
  ) {
    return false;
  }
  if (input.filterActive) return false;
  if (!input.rankedByVotes) return false;
  if (!Number.isFinite(input.optionCount) || input.optionCount <= planned) {
    return false;
  }
  return true;
}
