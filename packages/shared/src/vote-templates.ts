import type { VoteGuideLink } from "./vote.js";
import { normalizeSeasonMonth, seasonNameOfMonth } from "./vote.js";

const BEIJING_OFFSET_MINUTES = 8 * 60;

function toTimestamp(value: Date | string | number): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  return new Date(value).getTime();
}

/**
 * 格式化为北京时间（UTC+8）的「YYYY年M月D日 HH:mm」，
 * 用于投票说明中的截止时间，不依赖运行环境时区。
 */
export function formatBeijingVoteDeadline(
  value: Date | string | number
): string {
  const timestamp = toTimestamp(value);
  if (!Number.isFinite(timestamp)) return "—";
  const beijing = new Date(timestamp + BEIJING_OFFSET_MINUTES * 60_000);
  const year = beijing.getUTCFullYear();
  const month = beijing.getUTCMonth() + 1;
  const day = beijing.getUTCDate();
  const hour = String(beijing.getUTCHours()).padStart(2, "0");
  const minute = String(beijing.getUTCMinutes()).padStart(2, "0");
  return `${year}年${month}月${day}日 ${hour}:${minute}`;
}

export interface StandardVoteDescriptionInput {
  seasonYear: number;
  seasonMonth: number;
  visibleOptionCount?: number | null;
  plannedCount?: number | null;
  maxVotes: number;
  endTime: Date | string | number;
}

/**
 * 按腾讯问卷同款结构生成季度标准说明：目的、收录范围、候选与计划数量、
 * 开播时间排序、片源延迟说明、最多可选数与北京时间截止前可修改。
 */
export function buildStandardVoteDescription(
  input: StandardVoteDescriptionInput
): string {
  const year = Number.isFinite(input.seasonYear)
    ? Math.floor(input.seasonYear)
    : new Date().getFullYear();
  const month = normalizeSeasonMonth(input.seasonMonth);
  const seasonName = seasonNameOfMonth(month);
  const candidateCount =
    Number.isFinite(input.visibleOptionCount) &&
    (input.visibleOptionCount ?? 0) > 0
      ? Math.floor(input.visibleOptionCount as number)
      : null;
  const plannedCount =
    Number.isFinite(input.plannedCount) && (input.plannedCount ?? 0) > 0
      ? Math.floor(input.plannedCount as number)
      : null;
  const maxVotes =
    Number.isFinite(input.maxVotes) && input.maxVotes > 0
      ? Math.floor(input.maxVotes)
      : 10;
  const deadline = formatBeijingVoteDeadline(input.endTime);

  const purpose = `本投票用于收集大家对 ${year}年${month}月${seasonName}新番的观看计划，投票结果将作为番剧库本季收录与更新安排的参考。`;
  const scope = "本问卷仅包含番剧库接受的作品类型。";
  const candidates =
    candidateCount === null
      ? "本季候选正在整理中"
      : `本季候选共 ${candidateCount} 部`;
  const plan =
    plannedCount === null
      ? "。"
      : `，番剧库计划收录约 ${plannedCount} 部。`;
  const collection = `${candidates}${plan}选项按照番剧理论开播时间排序。预计排名靠前的作品将加入计划，部分番剧可能因介质等原因无法或延迟收录。`;
  const rules =
    deadline === "—"
      ? `您至多可选 ${maxVotes} 个。建议选择您确定观看的新番，若不确定可稍后再来，在截止时间前，问卷可修改。`
      : `您至多可选 ${maxVotes} 个。建议选择您确定观看的新番，若不确定可稍后再来，在截止时间（北京时间${deadline}）前，问卷可修改。`;

  return [purpose, scope, collection, rules].join("\n\n");
}

/**
 * 生成当前季度的常用外部导视链接；标题与顺序对齐常见新番投票的「相关资料」。
 */
export function buildVoteGuideLinks(
  year: number,
  month: number
): VoteGuideLink[] {
  const seasonMonth = normalizeSeasonMonth(month);
  const monthPadded = String(seasonMonth).padStart(2, "0");
  const biliPvKeyword = encodeURIComponent(
    `${year}年${seasonMonth}月新番PV 夏日幻听`
  );
  const biliGuideKeyword = encodeURIComponent(
    `${year}年${seasonMonth}月新番导视`
  );
  return [
    {
      title: `${year}年${seasonMonth}月新番 · Bangumi 番组计划`,
      url: `https://bgm.tv/anime/browser/airtime/${year}-${seasonMonth}`,
    },
    {
      title: `${year}年${seasonMonth}月新番表 · 动漫新番表 byHazx.`,
      url: `https://xf.hmacg.cn/xfb.php?t=${year}${monthPadded}`,
    },
    {
      title: `${year}年${seasonMonth}月新番表 · YuC's AnimeList`,
      url: `https://yuc.wiki/${year}${monthPadded}/`,
    },
    {
      title: `${year}年${seasonMonth}月新番 PV · 夏日幻听 MCE`,
      url: `https://search.bilibili.com/all?keyword=${biliPvKeyword}`,
    },
    {
      title: `${year}年${seasonMonth}月新番导视 · 哔哩哔哩`,
      url: `https://search.bilibili.com/all?keyword=${biliGuideKeyword}`,
    },
  ];
}
