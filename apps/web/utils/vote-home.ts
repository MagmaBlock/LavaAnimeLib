export const HOME_VOTE_DISMISS_PREFIX = "vote:home-dismiss:";

export function homeVoteDismissKey(pollId: number): string {
  return `${HOME_VOTE_DISMISS_PREFIX}${pollId}`;
}

export function isHomeVoteDismissed(
  storage: Pick<Storage, "getItem">,
  pollId: number
): boolean {
  try {
    return storage.getItem(homeVoteDismissKey(pollId)) === "1";
  } catch {
    return false;
  }
}

export function dismissHomeVote(
  storage: Pick<Storage, "setItem">,
  pollId: number
): void {
  try {
    storage.setItem(homeVoteDismissKey(pollId), "1");
  } catch {
    // Storage may be unavailable in private contexts; dismissal stays in-memory.
  }
}
