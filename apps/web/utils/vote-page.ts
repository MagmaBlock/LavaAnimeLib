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
 * 票数只允许出现在封面角标，元信息里绝不重复。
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
