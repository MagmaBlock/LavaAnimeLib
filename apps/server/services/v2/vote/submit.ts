import { and, count, countDistinct, eq, inArray } from "drizzle-orm";
import type { VotePollStatus, VoteSubmitResult } from "@lavaanime/shared";
import {
  isVoteOpen,
  resolveVotePhase,
  VOTE_MAX_REMARK_LENGTH,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { seasonVotePoll } from "../../../common/database/schema/season-vote-poll.js";
import { seasonVoteOption } from "../../../common/database/schema/season-vote-option.js";
import { seasonVoteBallot } from "../../../common/database/schema/season-vote-ballot.js";
import { seasonVoteChoice } from "../../../common/database/schema/season-vote-choice.js";
import { isDuplicateEntryError } from "../../../common/database/duplicate-entry.js";
import { withDeadlockRetry } from "../../../common/database/retry.js";
import { VoteServiceError } from "./errors.js";

export interface SubmitVoteInput {
  pollId: number;
  optionIds: number[];
  remark?: string;
}

function remarkLength(value: string): number {
  return [...value].length;
}

async function submitVoteTransaction(
  userId: number,
  pollId: number,
  optionIds: number[],
  remark: string | undefined
): Promise<VoteSubmitResult> {
  return db.transaction(async (tx) => {
    const pollRows = await tx
      .select()
      .from(seasonVotePoll)
      .where(eq(seasonVotePoll.id, pollId))
      .for("update");
    const poll = pollRows[0];
    if (!poll) throw new VoteServiceError(404, "投票期次不存在");
    if (poll.status === "draft") throw new VoteServiceError(400, "该投票尚未开放");

    const phaseInput = {
      status: poll.status as VotePollStatus,
      startTime: poll.startTime,
      endTime: poll.endTime,
    };
    if (!isVoteOpen(phaseInput)) {
      throw new VoteServiceError(
        400,
        resolveVotePhase(phaseInput) === "upcoming" ? "投票尚未开始" : "投票已截止"
      );
    }

    if (optionIds.length < 1) {
      throw new VoteServiceError(400, "请至少选择 1 部新番");
    }
    if (optionIds.length > poll.maxVotes) {
      throw new VoteServiceError(400, `最多只能选择 ${poll.maxVotes} 部新番`);
    }

    const matchedOptions = await tx
      .select({ id: seasonVoteOption.id })
      .from(seasonVoteOption)
      .where(
        and(
          eq(seasonVoteOption.pollId, poll.id),
          eq(seasonVoteOption.hidden, false),
          inArray(seasonVoteOption.id, optionIds)
        )
      );
    const validIds = new Set(matchedOptions.map((row) => row.id));
    if (optionIds.some((id) => !validIds.has(id))) {
      throw new VoteServiceError(400, "所选番剧不在本期候选列表中");
    }

    const existingBallots = await tx
      .select()
      .from(seasonVoteBallot)
      .where(
        and(eq(seasonVoteBallot.pollId, poll.id), eq(seasonVoteBallot.userId, userId))
      )
      .limit(1);
    const existingRemark = existingBallots[0]?.remark ?? "";
    const nextRemark = remark !== undefined ? remark.trim() : existingRemark;
    if (remarkLength(nextRemark) > VOTE_MAX_REMARK_LENGTH) {
      throw new VoteServiceError(400, `备注不能超过 ${VOTE_MAX_REMARK_LENGTH} 字`);
    }

    await tx
      .delete(seasonVoteChoice)
      .where(
        and(eq(seasonVoteChoice.pollId, poll.id), eq(seasonVoteChoice.userId, userId))
      );

    const now = new Date();
    await tx.insert(seasonVoteChoice).values(
      optionIds.map((optionId) => ({
        pollId: poll.id,
        userId,
        optionId,
        createdAt: now,
      }))
    );

    if (existingBallots.length > 0) {
      await tx
        .update(seasonVoteBallot)
        .set({ remark: nextRemark, updatedAt: now })
        .where(
          and(eq(seasonVoteBallot.pollId, poll.id), eq(seasonVoteBallot.userId, userId))
        );
    } else {
      await tx.insert(seasonVoteBallot).values({
        pollId: poll.id,
        userId,
        remark: nextRemark,
        createdAt: now,
        updatedAt: now,
      });
    }

    const exposeVoteCounts = Boolean(poll.showLiveVotes);
    let voteCounts: Record<number, number> | null = null;
    let totalVoters: number | null = null;
    if (exposeVoteCounts) {
      const countRows = await tx
        .select({ optionId: seasonVoteChoice.optionId, value: count() })
        .from(seasonVoteChoice)
        .where(eq(seasonVoteChoice.pollId, poll.id))
        .groupBy(seasonVoteChoice.optionId);
      voteCounts = {};
      for (const row of countRows) {
        voteCounts[row.optionId] = Number(row.value);
      }
      const [votersRow] = await tx
        .select({ value: countDistinct(seasonVoteChoice.userId) })
        .from(seasonVoteChoice)
        .where(eq(seasonVoteChoice.pollId, poll.id));
      totalVoters = Number(votersRow?.value ?? 0);
    }

    return {
      myOptionIds: optionIds,
      myRemark: nextRemark,
      totalVoters,
      voteCounts,
      showLiveVotes: exposeVoteCounts,
    };
  });
}

export async function submitVote(
  userId: number,
  input: SubmitVoteInput
): Promise<VoteSubmitResult> {
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new VoteServiceError(401, "请先登录");
  }
  const uniqueIds = [...new Set(input.optionIds)];
  if (uniqueIds.length < 1) {
    throw new VoteServiceError(400, "请至少选择 1 部新番");
  }
  if (input.remark !== undefined && remarkLength(input.remark.trim()) > VOTE_MAX_REMARK_LENGTH) {
    throw new VoteServiceError(400, `备注不能超过 ${VOTE_MAX_REMARK_LENGTH} 字`);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await withDeadlockRetry(
        () =>
          submitVoteTransaction(
            userId,
            input.pollId,
            uniqueIds,
            input.remark
          ),
        { label: "season-vote-submit" }
      );
    } catch (error) {
      if (isDuplicateEntryError(error) && attempt < 2) {
        lastError = error;
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new VoteServiceError(409, "投票提交冲突，请重试");
}
