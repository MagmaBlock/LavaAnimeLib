import { filterVoteDisplayTags } from "@lavaanime/shared";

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
