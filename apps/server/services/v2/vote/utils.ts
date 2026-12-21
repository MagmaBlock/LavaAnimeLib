import { and, count, countDistinct, eq } from "drizzle-orm";
import type {
  VoteGuideLink,
  VoteOption,
  VotePollStatus,
  VotePollWithPhase,
} from "@lavaanime/shared";
import { resolveVotePhase } from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { seasonVotePoll } from "../../../common/database/schema/season-vote-poll.js";
import { seasonVoteOption } from "../../../common/database/schema/season-vote-option.js";
import { seasonVoteChoice } from "../../../common/database/schema/season-vote-choice.js";
import { seasonVoteBallot } from "../../../common/database/schema/season-vote-ballot.js";
import { getBangumiImageSettings } from "../bangumi/image-settings.js";
import {
  transformBangumiImageUrl,
  type BangumiImageConfig,
} from "../../../common/tools/bangumi-image.js";
import { VoteServiceError } from "./errors.js";

export type VotePollRow = typeof seasonVotePoll.$inferSelect;
export type VoteOptionRow = typeof seasonVoteOption.$inferSelect;
export type VoteBallotRow = typeof seasonVoteBallot.$inferSelect;

export function readGuideLinks(value: unknown): VoteGuideLink[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const links: VoteGuideLink[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    const url = typeof record.url === "string" ? record.url.trim() : "";
    if (!title || !url) continue;
    links.push({ title, url });
  }
  return links;
}

export function readTags(value: unknown): string[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function serializePoll(row: VotePollRow, now: number = Date.now()): VotePollWithPhase {
  const status = row.status as VotePollStatus;
  return {
    id: row.id,
    title: row.title,
    seasonYear: row.seasonYear,
    seasonMonth: row.seasonMonth,
    description: row.description ?? "",
    guideLinks: readGuideLinks(row.guideLinks),
    maxVotes: row.maxVotes,
    plannedCount: row.plannedCount ?? null,
    startTime: row.startTime.toISOString(),
    endTime: row.endTime.toISOString(),
    status,
    showOnHome: Boolean(row.showOnHome),
    showOnIndex: Boolean(row.showOnIndex),
    showLiveVotes: Boolean(row.showLiveVotes),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    phase: resolveVotePhase(
      { status, startTime: row.startTime, endTime: row.endTime },
      now
    ),
  };
}

export async function getPollRowById(pollId: number): Promise<VotePollRow | null> {
  if (!Number.isInteger(pollId) || pollId <= 0) return null;
  const rows = await db
    .select()
    .from(seasonVotePoll)
    .where(eq(seasonVotePoll.id, pollId))
    .limit(1);
  return rows[0] ?? null;
}

export async function requirePollRow(
  pollId: number,
  options: { allowDraft?: boolean } = {}
): Promise<VotePollRow> {
  const poll = await getPollRowById(pollId);
  if (!poll) throw new VoteServiceError(404, "投票期次不存在");
  if (!options.allowDraft && poll.status === "draft") {
    throw new VoteServiceError(404, "投票期次不存在");
  }
  return poll;
}

export async function getPollRows(options: { includeDraft?: boolean } = {}): Promise<VotePollRow[]> {
  const rows = await db.select().from(seasonVotePoll);
  const filtered = options.includeDraft
    ? rows
    : rows.filter((row) => row.status !== "draft");
  return filtered.sort((a, b) => {
    const timeDiff = b.startTime.getTime() - a.startTime.getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.id - a.id;
  });
}

export async function getVoteCountMap(pollId: number): Promise<Map<number, number>> {
  const rows = await db
    .select({ optionId: seasonVoteChoice.optionId, value: count() })
    .from(seasonVoteChoice)
    .where(eq(seasonVoteChoice.pollId, pollId))
    .groupBy(seasonVoteChoice.optionId);
  const map = new Map<number, number>();
  for (const row of rows) {
    map.set(row.optionId, Number(row.value));
  }
  return map;
}

export async function getTotalVoters(pollId: number): Promise<number> {
  const [row] = await db
    .select({ value: countDistinct(seasonVoteChoice.userId) })
    .from(seasonVoteChoice)
    .where(eq(seasonVoteChoice.pollId, pollId));
  return Number(row?.value ?? 0);
}

export async function getUserVoteState(
  pollId: number,
  userId: number | undefined
): Promise<{ optionIds: number[]; remark: string }> {
  if (!userId) return { optionIds: [], remark: "" };
  const choices = await db
    .select({ optionId: seasonVoteChoice.optionId })
    .from(seasonVoteChoice)
    .where(
      and(
        eq(seasonVoteChoice.pollId, pollId),
        eq(seasonVoteChoice.userId, userId)
      )
    );
  const ballots = await db
    .select({ remark: seasonVoteBallot.remark })
    .from(seasonVoteBallot)
    .where(
      and(
        eq(seasonVoteBallot.pollId, pollId),
        eq(seasonVoteBallot.userId, userId)
      )
    )
    .limit(1);
  return {
    optionIds: choices.map((row) => row.optionId),
    remark: ballots[0]?.remark ?? "",
  };
}

export async function getVoteImageConfig(): Promise<BangumiImageConfig> {
  return getBangumiImageSettings();
}

export function serializeVoteOption(
  row: VoteOptionRow,
  voteCount: number | null,
  imageConfig: BangumiImageConfig
): VoteOption {
  return {
    id: row.id,
    bgmid: row.bgmid,
    title: row.title,
    originalTitle: row.originalTitle ?? null,
    poster: transformBangumiImageUrl(row.poster, imageConfig, { appendSuffix: true }),
    airDate: row.airDate ?? null,
    tags: readTags(row.tags),
    summary: row.summary ?? "",
    platform: row.platform ?? null,
    adminNote: row.adminNote ?? "",
    sortOrder: row.sortOrder,
    voteCount,
  };
}

/** 选择当前最适合展示的一期投票：进行中 > 即将开始 > 最近截止。 */
export function pickFeaturedPollRow(polls: VotePollRow[], now: number = Date.now()): VotePollRow | null {
  const publicPolls = polls.filter((poll) => poll.status !== "draft");
  if (publicPolls.length === 0) return null;

  const openPolls = publicPolls
    .filter((poll) => resolveVotePhase(
      { status: poll.status as VotePollStatus, startTime: poll.startTime, endTime: poll.endTime },
      now
    ) === "open")
    .sort((a, b) => b.startTime.getTime() - a.startTime.getTime());
  if (openPolls[0]) return openPolls[0];

  const upcomingPolls = publicPolls
    .filter((poll) => resolveVotePhase(
      { status: poll.status as VotePollStatus, startTime: poll.startTime, endTime: poll.endTime },
      now
    ) === "upcoming")
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  if (upcomingPolls[0]) return upcomingPolls[0];

  const closedPolls = publicPolls
    .filter((poll) => resolveVotePhase(
      { status: poll.status as VotePollStatus, startTime: poll.startTime, endTime: poll.endTime },
      now
    ) === "closed")
    .sort((a, b) => b.endTime.getTime() - a.endTime.getTime());
  return closedPolls[0] ?? null;
}
