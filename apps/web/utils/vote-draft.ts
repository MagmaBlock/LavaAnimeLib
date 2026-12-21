import { VOTE_MAX_REMARK_LENGTH } from "@lavaanime/shared";

export const VOTE_DRAFT_PREFIX = "vote:draft:";

export interface VoteDraftSnapshot {
  optionIds: number[];
  remark: string;
  updatedAt: number;
}

export interface VoteDraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 按期次与用户隔离草稿；未登录统一落到 guest 键，登录后可承接。 */
export function voteDraftKey(
  pollId: number,
  owner: number | string | null | undefined
): string {
  return `${VOTE_DRAFT_PREFIX}${pollId}:${owner ?? "guest"}`;
}

export function readVoteDraft(
  storage: VoteDraftStorage,
  key: string
): VoteDraftSnapshot | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.optionIds)) return null;
    const optionIds = record.optionIds.filter(
      (id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0
    );
    const remark = typeof record.remark === "string" ? record.remark : "";
    const updatedAt =
      typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
        ? record.updatedAt
        : 0;
    return { optionIds, remark, updatedAt };
  } catch {
    return null;
  }
}

export function writeVoteDraft(
  storage: VoteDraftStorage,
  key: string,
  snapshot: VoteDraftSnapshot
): void {
  try {
    storage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // 隐私模式或配额不足时静默降级，不影响投票本身。
  }
}

export function clearVoteDraft(storage: VoteDraftStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // 同上。
  }
}

/** 恢复前过滤已隐藏/删除的候选、去重并截断到 maxVotes。 */
export function sanitizeVoteDraft(
  draft: VoteDraftSnapshot,
  validOptionIds: ReadonlySet<number>,
  maxVotes: number
): VoteDraftSnapshot | null {
  const limit = Number.isFinite(maxVotes) ? Math.max(0, Math.floor(maxVotes)) : 0;
  const optionIds = [...new Set(draft.optionIds)]
    .filter((id) => validOptionIds.has(id))
    .slice(0, limit);
  const remark = [...draft.remark].slice(0, VOTE_MAX_REMARK_LENGTH).join("");
  if (optionIds.length === 0 && !remark.trim()) return null;
  return { optionIds, remark, updatedAt: draft.updatedAt };
}

export function hasVoteDraftChanges(
  draft: VoteDraftSnapshot,
  savedIds: readonly number[],
  savedRemark: string
): boolean {
  if (draft.remark !== savedRemark) return true;
  if (draft.optionIds.length !== savedIds.length) return true;
  const saved = new Set(savedIds);
  return draft.optionIds.some((id) => !saved.has(id));
}

/** 登录用户尚无本期提交、也没有自己的草稿时，承接游客暂存。 */
export function shouldAdoptGuestDraft(input: {
  userDraft: VoteDraftSnapshot | null;
  guestDraft: VoteDraftSnapshot | null;
  serverHasSubmission: boolean;
}): boolean {
  return !input.userDraft && Boolean(input.guestDraft) && !input.serverHasSubmission;
}
