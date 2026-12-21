import { setTimeout as delay } from "node:timers/promises";
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
} from "drizzle-orm";
import type {
  AdminVoteBallot,
  AdminVoteImportResult,
  AdminVoteOption,
  AdminVotePollDetailData,
  AdminVotePollSummary,
  VoteGuideLink,
  VotePollStatus,
} from "@lavaanime/shared";
import {
  getVoteQuarterRange,
  normalizeSeasonMonth,
  VOTE_DEFAULT_MAX_VOTES,
  VOTE_DEFAULT_PLANNED_COUNT,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { seasonVotePoll } from "../../../common/database/schema/season-vote-poll.js";
import { seasonVoteOption } from "../../../common/database/schema/season-vote-option.js";
import { seasonVoteBallot } from "../../../common/database/schema/season-vote-ballot.js";
import { seasonVoteChoice } from "../../../common/database/schema/season-vote-choice.js";
import { log } from "../../../common/tools/logger.js";
import { withDeadlockRetry } from "../../../common/database/retry.js";
import {
  getBangumiSubjects,
  searchBangumiSubjects,
} from "../bangumi/api.js";
import {
  getBangumiSearchRawLength,
  getBangumiSearchTotal,
  parseBangumiSearchResults,
  parseBangumiSubjectForVote,
  type ParsedBangumiVoteOption,
} from "../vote/bangumi.js";
import {
  getPollRows,
  getTotalVoters,
  getVoteCountMap,
  getVoteImageConfig,
  readGuideLinks,
  requirePollRow,
  serializePoll,
  serializeVoteOption,
  type VotePollRow,
} from "../vote/utils.js";
import { VoteServiceError } from "../vote/errors.js";
import { findUsersByIDs } from "../user/user.js";

// Bangumi 搜索接口每页最多返回 20 条（即使 limit 传 50 也只给 20 条），
// 因此页大小必须对齐 20，并按实际返回条数推进 offset。
const IMPORT_PAGE_SIZE = 20;
const IMPORT_MAX_PAGES = 25;
const IMPORT_PAGE_DELAY_MS = 200;

export async function getAdminVoteList(): Promise<AdminVotePollSummary[]> {
  const polls = await getPollRows({ includeDraft: true });
  if (polls.length === 0) return [];
  const pollIds = polls.map((poll) => poll.id);

  const totalOptionRows = await db
    .select({ pollId: seasonVoteOption.pollId, value: count() })
    .from(seasonVoteOption)
    .where(inArray(seasonVoteOption.pollId, pollIds))
    .groupBy(seasonVoteOption.pollId);
  const visibleOptionRows = await db
    .select({ pollId: seasonVoteOption.pollId, value: count() })
    .from(seasonVoteOption)
    .where(
      and(
        inArray(seasonVoteOption.pollId, pollIds),
        eq(seasonVoteOption.hidden, false)
      )
    )
    .groupBy(seasonVoteOption.pollId);
  const voterRows = await db
    .select({ pollId: seasonVoteChoice.pollId, value: countDistinct(seasonVoteChoice.userId) })
    .from(seasonVoteChoice)
    .where(inArray(seasonVoteChoice.pollId, pollIds))
    .groupBy(seasonVoteChoice.pollId);

  const totalMap = new Map(totalOptionRows.map((row) => [row.pollId, Number(row.value)]));
  const visibleMap = new Map(visibleOptionRows.map((row) => [row.pollId, Number(row.value)]));
  const voterMap = new Map(voterRows.map((row) => [row.pollId, Number(row.value)]));

  return polls.map((poll) => {
    const serialized = serializePoll(poll);
    return {
      ...serialized,
      createdAt: poll.createdAt.toISOString(),
      updatedAt: poll.updatedAt.toISOString(),
      optionCount: totalMap.get(poll.id) ?? 0,
      visibleOptionCount: visibleMap.get(poll.id) ?? 0,
      totalVoters: voterMap.get(poll.id) ?? 0,
    };
  });
}

export async function getAdminVoteDetail(pollId: number): Promise<AdminVotePollDetailData> {
  const poll = await requirePollRow(pollId, { allowDraft: true });
  const optionRows = await db
    .select()
    .from(seasonVoteOption)
    .where(eq(seasonVoteOption.pollId, poll.id))
    .orderBy(asc(seasonVoteOption.sortOrder), asc(seasonVoteOption.id));
  const countMap = await getVoteCountMap(poll.id);
  const imageConfig = await getVoteImageConfig();
  const options: AdminVoteOption[] = optionRows.map((row) => {
    const serialized = serializeVoteOption(
      row,
      countMap.get(row.id) ?? 0,
      imageConfig
    );
    return {
      ...serialized,
      voteCount: serialized.voteCount ?? 0,
      hidden: Boolean(row.hidden),
    };
  });
  const totalVoters = await getTotalVoters(poll.id);

  const ballotRows = await db
    .select()
    .from(seasonVoteBallot)
    .where(eq(seasonVoteBallot.pollId, poll.id))
    .orderBy(desc(seasonVoteBallot.updatedAt));
  const choiceRows = await db
    .select({
      userId: seasonVoteChoice.userId,
      optionId: seasonVoteChoice.optionId,
    })
    .from(seasonVoteChoice)
    .where(eq(seasonVoteChoice.pollId, poll.id));

  const choicesByUser = new Map<number, number[]>();
  for (const row of choiceRows) {
    const list = choicesByUser.get(row.userId) ?? [];
    list.push(row.optionId);
    choicesByUser.set(row.userId, list);
  }

  const users = await findUsersByIDs(ballotRows.map((row) => row.userId));
  const ballots: AdminVoteBallot[] = [];
  for (const row of ballotRows) {
    const optionIds = choicesByUser.get(row.userId) ?? [];
    const remark = row.remark ?? "";
    if (optionIds.length === 0 && !remark.trim()) continue;
    const user = users.get(row.userId);
    ballots.push({
      userId: row.userId,
      userName: user?.name ?? `用户 #${row.userId}`,
      avatarUrl: user?.avatarUrl ?? null,
      optionIds,
      optionCount: optionIds.length,
      remark,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  return {
    poll: serializePoll(poll),
    options,
    totalVoters,
    ballots,
  };
}

export interface SaveVotePollInput {
  id?: number;
  title: string;
  seasonYear: number;
  seasonMonth: number;
  description?: string;
  guideLinks?: VoteGuideLink[];
  maxVotes?: number;
  plannedCount?: number | null;
  startTime?: Date;
  endTime?: Date;
  status?: VotePollStatus;
  showOnHome?: boolean;
  showOnIndex?: boolean;
  showLiveVotes?: boolean;
  cloneFromPollId?: number;
}

function assertTimeRange(startTime: Date, endTime: Date): void {
  if (
    !(startTime instanceof Date) ||
    !(endTime instanceof Date) ||
    Number.isNaN(startTime.getTime()) ||
    Number.isNaN(endTime.getTime())
  ) {
    throw new VoteServiceError(400, "起止时间格式不正确");
  }
  if (endTime.getTime() <= startTime.getTime()) {
    throw new VoteServiceError(400, "截止时间必须晚于开始时间");
  }
}

export async function saveVotePoll(
  input: SaveVotePollInput,
  adminUserId: number
): Promise<{ id: number }> {
  if (input.id) {
    const current = await requirePollRow(input.id, { allowDraft: true });
    const startTime = input.startTime ?? current.startTime;
    const endTime = input.endTime ?? current.endTime;
    assertTimeRange(startTime, endTime);
    const merged = {
      title: input.title ?? current.title,
      seasonYear: input.seasonYear ?? current.seasonYear,
      seasonMonth: normalizeSeasonMonth(input.seasonMonth ?? current.seasonMonth),
      description: input.description ?? current.description ?? "",
      guideLinks: input.guideLinks ?? readGuideLinks(current.guideLinks),
      maxVotes: input.maxVotes ?? current.maxVotes,
      plannedCount:
        input.plannedCount !== undefined
          ? input.plannedCount
          : current.plannedCount ?? null,
      startTime,
      endTime,
      status: input.status ?? (current.status as VotePollStatus),
      showOnHome: input.showOnHome ?? Boolean(current.showOnHome),
      showOnIndex: input.showOnIndex ?? Boolean(current.showOnIndex),
      showLiveVotes:
        input.showLiveVotes ?? Boolean(current.showLiveVotes),
    };
    if (!merged.title.trim()) throw new VoteServiceError(400, "请填写投票标题");
    await db
      .update(seasonVotePoll)
      .set({ ...merged, updatedAt: new Date() })
      .where(eq(seasonVotePoll.id, current.id));
    return { id: current.id };
  }

  let clone: VotePollRow | null = null;
  if (input.cloneFromPollId) {
    clone = await requirePollRow(input.cloneFromPollId, { allowDraft: true });
  }
  const startTime = input.startTime;
  const endTime = input.endTime;
  if (!startTime || !endTime) {
    throw new VoteServiceError(400, "请填写起止时间");
  }
  assertTimeRange(startTime, endTime);

  const values = {
    title: input.title.trim(),
    seasonYear: input.seasonYear,
    seasonMonth: normalizeSeasonMonth(input.seasonMonth),
    description: input.description ?? clone?.description ?? "",
    guideLinks: input.guideLinks ?? readGuideLinks(clone?.guideLinks),
    maxVotes: input.maxVotes ?? clone?.maxVotes ?? VOTE_DEFAULT_MAX_VOTES,
    plannedCount:
      input.plannedCount !== undefined
        ? input.plannedCount
        : clone
          ? clone.plannedCount ?? null
          : VOTE_DEFAULT_PLANNED_COUNT,
    startTime,
    endTime,
    status: input.status ?? "draft",
    showOnHome: input.showOnHome ?? (clone ? Boolean(clone.showOnHome) : true),
    showOnIndex: input.showOnIndex ?? (clone ? Boolean(clone.showOnIndex) : true),
    showLiveVotes:
      input.showLiveVotes ??
      (clone ? Boolean(clone.showLiveVotes) : true),
    createdBy: adminUserId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  if (!values.title) throw new VoteServiceError(400, "请填写投票标题");
  const [result] = await db.insert(seasonVotePoll).values(values);
  return { id: Number(result.insertId) };
}

export async function deleteVotePoll(pollId: number): Promise<{ deleted: true }> {
  await requirePollRow(pollId, { allowDraft: true });
  await withDeadlockRetry(
    () =>
      db.transaction(async (tx) => {
        await tx.delete(seasonVoteChoice).where(eq(seasonVoteChoice.pollId, pollId));
        await tx.delete(seasonVoteBallot).where(eq(seasonVoteBallot.pollId, pollId));
        await tx.delete(seasonVoteOption).where(eq(seasonVoteOption.pollId, pollId));
        await tx.delete(seasonVotePoll).where(eq(seasonVotePoll.id, pollId));
      }),
    { label: "season-vote-delete" }
  );
  return { deleted: true };
}

async function fetchSeasonOptionsFromBangumi(
  year: number,
  month: number
): Promise<ParsedBangumiVoteOption[]> {
  const { startDate, endDate } = getVoteQuarterRange(year, month);
  const collected = new Map<number, ParsedBangumiVoteOption>();
  let offset = 0;
  let total = 0;
  for (let page = 0; page < IMPORT_MAX_PAGES; page += 1) {
    if (page > 0) await delay(IMPORT_PAGE_DELAY_MS);
    let raw: unknown;
    try {
      raw = await searchBangumiSubjects({
        filter: {
          type: [2],
          air_date: [`>=${startDate}`, `<${endDate}`],
          nsfw: false,
        },
        limit: IMPORT_PAGE_SIZE,
        offset,
        sort: "rank",
      });
    } catch (error) {
      log.warn({ err: error }, "Bangumi 季度新番搜索失败");
      throw new VoteServiceError(503, "Bangumi 番剧列表获取失败，请稍后重试");
    }
    const rawLength = getBangumiSearchRawLength(raw);
    const pageTotal = getBangumiSearchTotal(raw);
    if (pageTotal > 0) total = pageTotal;
    const parsed = parseBangumiSearchResults(raw);
    for (const item of parsed) {
      if (!collected.has(item.bgmid)) collected.set(item.bgmid, item);
    }
    offset += rawLength;
    if (rawLength === 0) break;
    if (total > 0 && offset >= total) break;
  }
  if (total > 0 && offset < total) {
    log.warn(
      { year, month, total, fetched: offset, pages: IMPORT_MAX_PAGES },
      "Bangumi 季度导入达到分页安全上限，结果可能不完整"
    );
  }
  return [...collected.values()].sort((a, b) => {
    const aDate = a.airDate ?? "9999-99-99";
    const bDate = b.airDate ?? "9999-99-99";
    if (aDate !== bDate) return aDate < bDate ? -1 : 1;
    return a.bgmid - b.bgmid;
  });
}

export async function importBangumiSeasonOptions(
  pollId: number,
  year: number,
  month: number
): Promise<AdminVoteImportResult> {
  await requirePollRow(pollId, { allowDraft: true });
  const items = await fetchSeasonOptionsFromBangumi(year, month);

  let imported = 0;
  let updated = 0;
  if (items.length > 0) {
    await withDeadlockRetry(
      () =>
        db.transaction(async (tx) => {
          const existingRows = await tx
            .select({
              id: seasonVoteOption.id,
              bgmid: seasonVoteOption.bgmid,
            })
            .from(seasonVoteOption)
            .where(eq(seasonVoteOption.pollId, pollId));
          const existingMap = new Map(existingRows.map((row) => [row.bgmid, row.id]));

          for (let index = 0; index < items.length; index += 1) {
            const item = items[index];
            const sortOrder = index + 1;
            const metadata = {
              title: item.title,
              originalTitle: item.originalTitle,
              poster: item.poster,
              airDate: item.airDate,
              tags: item.tags,
              summary: item.summary,
              platform: item.platform,
              sortOrder,
            };
            const existingId = existingMap.get(item.bgmid);
            if (existingId) {
              // 元数据刷新，但保留管理员之前勾选的 hidden 状态
              await tx
                .update(seasonVoteOption)
                .set(metadata)
                .where(eq(seasonVoteOption.id, existingId));
              updated += 1;
            } else {
              await tx.insert(seasonVoteOption).values({
                pollId,
                bgmid: item.bgmid,
                ...metadata,
                hidden: false,
              });
              imported += 1;
            }
          }

          // 统一重排 sortOrder：本季条目按开播日期占 1..N，手工添加或已下架条目按原顺序排在后面，
          // 避免先少量导入、再手工添加、再全量导入时出现重复的 sortOrder。
          const importRank = new Map(
            items.map((item, index) => [item.bgmid, index + 1])
          );
          const allRows = await tx
            .select({
              id: seasonVoteOption.id,
              bgmid: seasonVoteOption.bgmid,
              sortOrder: seasonVoteOption.sortOrder,
            })
            .from(seasonVoteOption)
            .where(eq(seasonVoteOption.pollId, pollId))
            .orderBy(asc(seasonVoteOption.sortOrder), asc(seasonVoteOption.id));
          let trailingRank = items.length + 1;
          for (const row of allRows) {
            const importedRank = importRank.get(row.bgmid);
            const targetRank = importedRank ?? trailingRank;
            if (importedRank === undefined) trailingRank += 1;
            if (row.sortOrder === targetRank) continue;
            await tx
              .update(seasonVoteOption)
              .set({ sortOrder: targetRank })
              .where(eq(seasonVoteOption.id, row.id));
          }
        }),
      { label: "season-vote-import" }
    );
  }

  return { imported, updated, total: imported + updated };
}

export async function addBangumiOption(
  pollId: number,
  bgmid: number
): Promise<{ id: number; existed: boolean }> {
  await requirePollRow(pollId, { allowDraft: true });
  let raw: unknown;
  try {
    raw = await getBangumiSubjects(bgmid);
  } catch (error) {
    log.warn({ err: error, bgmid }, "Bangumi 单部番剧获取失败");
    throw new VoteServiceError(503, "Bangumi 番剧信息获取失败，请稍后重试");
  }
  const parsed = parseBangumiSubjectForVote(raw);
  if (!parsed) throw new VoteServiceError(400, "Bangumi 返回的番剧数据无效");

  const existingRows = await db
    .select()
    .from(seasonVoteOption)
    .where(
      and(
        eq(seasonVoteOption.pollId, pollId),
        eq(seasonVoteOption.bgmid, parsed.bgmid)
      )
    )
    .limit(1);
  const metadata = {
    title: parsed.title,
    originalTitle: parsed.originalTitle,
    poster: parsed.poster,
    airDate: parsed.airDate,
    tags: parsed.tags,
    summary: parsed.summary,
    platform: parsed.platform,
  };
  const existing = existingRows[0];
  if (existing) {
    await db
      .update(seasonVoteOption)
      .set({ ...metadata, hidden: false })
      .where(eq(seasonVoteOption.id, existing.id));
    return { id: existing.id, existed: true };
  }

  const lastRows = await db
    .select({ sortOrder: seasonVoteOption.sortOrder })
    .from(seasonVoteOption)
    .where(eq(seasonVoteOption.pollId, pollId))
    .orderBy(desc(seasonVoteOption.sortOrder))
    .limit(1);
  const sortOrder = (lastRows[0]?.sortOrder ?? 0) + 1;
  const [result] = await db.insert(seasonVoteOption).values({
    pollId,
    bgmid: parsed.bgmid,
    ...metadata,
    hidden: false,
    sortOrder,
  });
  return { id: Number(result.insertId), existed: false };
}

export async function setOptionsVisibility(
  pollId: number,
  optionIds: number[],
  hidden: boolean
): Promise<{ updated: number }> {
  await requirePollRow(pollId, { allowDraft: true });
  const uniqueIds = [...new Set(optionIds)];
  if (uniqueIds.length === 0) throw new VoteServiceError(400, "请选择要操作的候选番");
  const rows = await db
    .select({ id: seasonVoteOption.id })
    .from(seasonVoteOption)
    .where(
      and(
        eq(seasonVoteOption.pollId, pollId),
        inArray(seasonVoteOption.id, uniqueIds)
      )
    );
  if (rows.length !== uniqueIds.length) {
    throw new VoteServiceError(404, "部分候选番不存在");
  }
  await db
    .update(seasonVoteOption)
    .set({ hidden })
    .where(
      and(
        eq(seasonVoteOption.pollId, pollId),
        inArray(seasonVoteOption.id, uniqueIds)
      )
    );
  return { updated: uniqueIds.length };
}

export async function removeVoteOption(
  pollId: number,
  optionId: number,
  force = false
): Promise<{ removed: true; deletedChoices: number }> {
  await requirePollRow(pollId, { allowDraft: true });
  const optionRows = await db
    .select({ id: seasonVoteOption.id })
    .from(seasonVoteOption)
    .where(
      and(eq(seasonVoteOption.pollId, pollId), eq(seasonVoteOption.id, optionId))
    )
    .limit(1);
  if (!optionRows[0]) throw new VoteServiceError(404, "候选番不存在");

  const [choiceCountRow] = await db
    .select({ value: count() })
    .from(seasonVoteChoice)
    .where(
      and(
        eq(seasonVoteChoice.pollId, pollId),
        eq(seasonVoteChoice.optionId, optionId)
      )
    );
  const deletedChoices = Number(choiceCountRow?.value ?? 0);
  if (deletedChoices > 0 && !force) {
    throw new VoteServiceError(
      409,
      `该候选已有 ${deletedChoices} 票，确认后可强制移除`
    );
  }

  await withDeadlockRetry(
    () =>
      db.transaction(async (tx) => {
        await tx
          .delete(seasonVoteChoice)
          .where(
            and(
              eq(seasonVoteChoice.pollId, pollId),
              eq(seasonVoteChoice.optionId, optionId)
            )
          );
        await tx
          .delete(seasonVoteOption)
          .where(
            and(
              eq(seasonVoteOption.pollId, pollId),
              eq(seasonVoteOption.id, optionId)
            )
          );
      }),
    { label: "season-vote-option-remove" }
  );
  return { removed: true, deletedChoices };
}
