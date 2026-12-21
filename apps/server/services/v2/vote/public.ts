import { and, asc, count, countDistinct, eq, inArray } from "drizzle-orm";
import type {
  VoteActivePoll,
  VotePollDetailData,
  VotePollListItem,
} from "@lavaanime/shared";
import {
  canExposeVoteCounts,
  pickBannerPosters,
  VOTE_BANNER_POSTER_LIMIT,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { seasonVoteOption } from "../../../common/database/schema/season-vote-option.js";
import { seasonVoteChoice } from "../../../common/database/schema/season-vote-choice.js";
import {
  getPollRows,
  getTotalVoters,
  getUserVoteState,
  getVoteCountMap,
  getVoteImageConfig,
  pickFeaturedPollRow,
  requirePollRow,
  serializePoll,
  serializeVoteOption,
} from "./utils.js";
import { VoteServiceError } from "./errors.js";

export async function getActiveVotePoll(userId?: number): Promise<VoteActivePoll | null> {
  const polls = await getPollRows();
  const poll = pickFeaturedPollRow(polls);
  if (!poll) return null;

  const options = await db
    .select()
    .from(seasonVoteOption)
    .where(
      and(eq(seasonVoteOption.pollId, poll.id), eq(seasonVoteOption.hidden, false))
    )
    .orderBy(asc(seasonVoteOption.sortOrder), asc(seasonVoteOption.id));
  const imageConfig = await getVoteImageConfig();
  const transformedPosters = options.map((option) =>
    serializeVoteOption(option, 0, imageConfig).poster
  );
  const posters = pickBannerPosters(transformedPosters, VOTE_BANNER_POSTER_LIMIT);
  const userState = await getUserVoteState(poll.id, userId);
  const serialized = serializePoll(poll);
  const exposeVoteCounts = canExposeVoteCounts(serialized);
  const totalVoters = exposeVoteCounts
    ? await getTotalVoters(poll.id)
    : null;

  return {
    id: serialized.id,
    title: serialized.title,
    seasonYear: serialized.seasonYear,
    seasonMonth: serialized.seasonMonth,
    phase: serialized.phase,
    startTime: serialized.startTime,
    endTime: serialized.endTime,
    maxVotes: serialized.maxVotes,
    plannedCount: serialized.plannedCount,
    totalVoters,
    optionCount: options.length,
    userVotedCount: userState.optionIds.length,
    showOnHome: serialized.showOnHome,
    showOnIndex: serialized.showOnIndex,
    showLiveVotes: serialized.showLiveVotes,
    posters,
  };
}

export async function listPublicVotes(): Promise<VotePollListItem[]> {
  const polls = await getPollRows();
  if (polls.length === 0) return [];

  const pollIds = polls.map((poll) => poll.id);
  const optionRows = await db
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

  const optionCountMap = new Map(optionRows.map((row) => [row.pollId, Number(row.value)]));
  const voterMap = new Map(voterRows.map((row) => [row.pollId, Number(row.value)]));

  return polls.map((poll) => {
    const serialized = serializePoll(poll);
    const exposeVoteCounts = canExposeVoteCounts(serialized);
    return {
      id: serialized.id,
      title: serialized.title,
      seasonYear: serialized.seasonYear,
      seasonMonth: serialized.seasonMonth,
      phase: serialized.phase,
      status: serialized.status,
      startTime: serialized.startTime,
      endTime: serialized.endTime,
      maxVotes: serialized.maxVotes,
      plannedCount: serialized.plannedCount,
      optionCount: optionCountMap.get(poll.id) ?? 0,
      totalVoters: exposeVoteCounts ? voterMap.get(poll.id) ?? 0 : null,
      showLiveVotes: serialized.showLiveVotes,
    };
  });
}

export async function getPublicVoteDetail(
  pollId: number | undefined,
  userId?: number
): Promise<VotePollDetailData> {
  let poll;
  if (pollId !== undefined) {
    poll = await requirePollRow(pollId, { allowDraft: false });
  } else {
    const featured = pickFeaturedPollRow(await getPollRows());
    if (!featured) throw new VoteServiceError(404, "暂无投票期次");
    poll = featured;
  }

  const optionRows = await db
    .select()
    .from(seasonVoteOption)
    .where(
      and(eq(seasonVoteOption.pollId, poll.id), eq(seasonVoteOption.hidden, false))
    )
    .orderBy(asc(seasonVoteOption.sortOrder), asc(seasonVoteOption.id));
  const serialized = serializePoll(poll);
  const exposeVoteCounts = canExposeVoteCounts(serialized);
  const countMap = exposeVoteCounts
    ? await getVoteCountMap(poll.id)
    : null;
  const imageConfig = await getVoteImageConfig();
  const options = optionRows.map((row) =>
    serializeVoteOption(
      row,
      exposeVoteCounts ? countMap?.get(row.id) ?? 0 : null,
      imageConfig
    )
  );
  const totalVoters = exposeVoteCounts
    ? await getTotalVoters(poll.id)
    : null;
  const userState = await getUserVoteState(poll.id, userId);

  return {
    poll: serialized,
    options,
    totalVoters,
    showLiveVotes: serialized.showLiveVotes,
    myOptionIds: userState.optionIds,
    myRemark: userState.remark,
  };
}
