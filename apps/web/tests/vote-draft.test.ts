import { describe, expect, it } from "vitest";
import {
  clearVoteDraft,
  hasVoteDraftChanges,
  readVoteDraft,
  sanitizeVoteDraft,
  shouldAdoptGuestDraft,
  voteDraftKey,
  writeVoteDraft,
  type VoteDraftSnapshot,
} from "../utils/vote-draft";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe("投票本地未提交草稿", () => {
  it("按期次与用户隔离键，游客统一落到 guest", () => {
    expect(voteDraftKey(3, 42)).toBe("vote:draft:3:42");
    expect(voteDraftKey(3, null)).toBe("vote:draft:3:guest");
    expect(voteDraftKey(3, undefined)).toBe("vote:draft:3:guest");
  });

  it("读写与清除容错，损坏 JSON 视为无草稿", () => {
    const storage = memoryStorage();
    expect(readVoteDraft(storage, "k")).toBeNull();
    writeVoteDraft(storage, "k", {
      optionIds: [1, 2],
      remark: " 备注 ",
      updatedAt: 123,
    });
    expect(readVoteDraft(storage, "k")).toEqual({
      optionIds: [1, 2],
      remark: " 备注 ",
      updatedAt: 123,
    });
    storage.setItem("bad", "{oops");
    expect(readVoteDraft(storage, "bad")).toBeNull();
    clearVoteDraft(storage, "k");
    expect(readVoteDraft(storage, "k")).toBeNull();
  });

  it("恢复前过滤已隐藏/删除候选、去重并截断到上限", () => {
    const draft: VoteDraftSnapshot = {
      optionIds: [1, 2, 2, 99, 3, 4],
      remark: "x".repeat(600),
      updatedAt: 1,
    };
    const sanitized = sanitizeVoteDraft(draft, new Set([1, 2, 3, 4]), 3);
    expect(sanitized?.optionIds).toEqual([1, 2, 3]);
    expect([...(sanitized?.remark ?? "")].length).toBe(500);
    expect(
      sanitizeVoteDraft({ ...draft, optionIds: [99], remark: " " }, new Set([1]), 3)
    ).toBeNull();
    expect(
      sanitizeVoteDraft({ ...draft, optionIds: [1] }, new Set([1]), 0)?.optionIds
    ).toEqual([]);
  });

  it("与服务端已提交内容比较，判断是否存在未提交修改", () => {
    const draft: VoteDraftSnapshot = {
      optionIds: [1, 2],
      remark: "备注",
      updatedAt: 1,
    };
    expect(hasVoteDraftChanges(draft, [2, 1], "备注")).toBe(false);
    expect(hasVoteDraftChanges(draft, [1], "备注")).toBe(true);
    expect(hasVoteDraftChanges(draft, [1, 2], "旧备注")).toBe(true);
  });

  it("仅在账号尚无提交且没有自己草稿时承接游客草稿", () => {
    const guestDraft: VoteDraftSnapshot = {
      optionIds: [1],
      remark: "",
      updatedAt: 1,
    };
    expect(
      shouldAdoptGuestDraft({
        userDraft: null,
        guestDraft,
        serverHasSubmission: false,
      })
    ).toBe(true);
    expect(
      shouldAdoptGuestDraft({
        userDraft: null,
        guestDraft,
        serverHasSubmission: true,
      })
    ).toBe(false);
    expect(
      shouldAdoptGuestDraft({
        userDraft: { ...guestDraft, optionIds: [2] },
        guestDraft,
        serverHasSubmission: false,
      })
    ).toBe(false);
    expect(
      shouldAdoptGuestDraft({
        userDraft: null,
        guestDraft: null,
        serverHasSubmission: false,
      })
    ).toBe(false);
  });
});
