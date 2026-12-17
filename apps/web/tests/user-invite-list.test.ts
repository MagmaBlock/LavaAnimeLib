import { describe, expect, it } from "vitest";
import type {
  InviteCodeStatus,
  InvitedUserItem,
  UserInviteCodeItem,
} from "@lavaanime/shared";
import {
  USER_INVITE_PAGE_SIZE,
  clampPage,
  createDefaultInviteCodeFilters,
  createDefaultInvitedUserFilters,
  filterInviteCodes,
  filterInvitedUsers,
  getInviteCodeCounts,
  getInvitedUserCounts,
  getTotalPages,
  isInviteCodeFilterActive,
  paginateItems,
} from "../utils/user-invite-list";

function makeCode(
  index: number,
  overrides: Partial<UserInviteCodeItem> = {},
): UserInviteCodeItem {
  return {
    code: `CODE${index}`,
    source: "user",
    status: "valid",
    createTime: "2026-12-01T00:00:00.000Z",
    expirationTime: null,
    useTime: null,
    revokedAt: null,
    usedBy: null,
    ...overrides,
  };
}

function makeFriend(
  index: number,
  overrides: Partial<InvitedUserItem> = {},
): InvitedUserItem {
  return {
    id: index,
    name: `好友${index}`,
    avatarUrl: null,
    registerTime: "2026-12-01T00:00:00.000Z",
    inviteCode: `CODE${index}`,
    source: "user",
    ...overrides,
  };
}

function makeCodes(spec: Array<[InviteCodeSource, InviteCodeStatus]>): UserInviteCodeItem[] {
  return spec.map(([source, status], index) =>
    makeCode(index, { source, status }),
  );
}

type InviteCodeSource = UserInviteCodeItem["source"];

describe("getInviteCodeCounts", () => {
  it("统计来源与状态数量", () => {
    const codes = makeCodes([
      ["admin", "valid"],
      ["admin", "used"],
      ["admin", "used"],
      ["user", "valid"],
      ["user", "expired"],
      ["user", "revoked"],
    ]);
    expect(getInviteCodeCounts([])).toEqual({
      total: 0,
      admin: 0,
      user: 0,
      valid: 0,
      used: 0,
      expired: 0,
      revoked: 0,
    });
    expect(getInviteCodeCounts(codes)).toEqual({
      total: 6,
      admin: 3,
      user: 3,
      valid: 2,
      used: 2,
      expired: 1,
      revoked: 1,
    });
  });
});

describe("createDefaultInviteCodeFilters", () => {
  it("管理员存在系统码时默认隐藏系统码", () => {
    const codes = makeCodes([
      ["admin", "valid"],
      ["user", "valid"],
    ]);
    expect(createDefaultInviteCodeFilters(codes, true)).toEqual({
      hideAdmin: true,
      hideUsed: false,
      hideExpired: false,
      hideRevoked: false,
    });
  });

  it("管理员没有系统码时默认不隐藏", () => {
    const codes = makeCodes([["user", "valid"]]);
    expect(createDefaultInviteCodeFilters(codes, true)).toEqual({
      hideAdmin: false,
      hideUsed: false,
      hideExpired: false,
      hideRevoked: false,
    });
  });

  it("普通用户即使存在系统码也不默认隐藏", () => {
    const codes = makeCodes([["admin", "valid"]]);
    expect(createDefaultInviteCodeFilters(codes, false)).toEqual({
      hideAdmin: false,
      hideUsed: false,
      hideExpired: false,
      hideRevoked: false,
    });
  });
});

describe("filterInviteCodes", () => {
  const codes = makeCodes([
    ["admin", "valid"],
    ["admin", "used"],
    ["admin", "expired"],
    ["admin", "revoked"],
    ["user", "valid"],
    ["user", "used"],
    ["user", "expired"],
    ["user", "revoked"],
  ]);

  it("关闭全部筛选时返回全部邀请码并保持顺序", () => {
    const filtered = filterInviteCodes(codes, {
      hideAdmin: false,
      hideUsed: false,
      hideExpired: false,
      hideRevoked: false,
    });
    expect(filtered).toHaveLength(8);
    expect(filtered.map((item) => item.code)).toEqual(codes.map((item) => item.code));
  });

  it("隐藏系统邀请码只保留自助码", () => {
    const filtered = filterInviteCodes(codes, {
      hideAdmin: true,
      hideUsed: false,
      hideExpired: false,
      hideRevoked: false,
    });
    expect(filtered).toHaveLength(4);
    expect(filtered.every((item) => item.source === "user")).toBe(true);
  });

  it("可以任意组合隐藏已使用 / 已过期 / 已撤销", () => {
    const filtered = filterInviteCodes(codes, {
      hideAdmin: true,
      hideUsed: true,
      hideExpired: true,
      hideRevoked: true,
    });
    expect(filtered).toEqual([codes[4]]);
  });

  it("多选组合同时生效", () => {
    const filtered = filterInviteCodes(codes, {
      hideAdmin: false,
      hideUsed: true,
      hideExpired: true,
      hideRevoked: false,
    });
    expect(filtered.map((item) => `${item.source}:${item.status}`)).toEqual([
      "admin:valid",
      "admin:revoked",
      "user:valid",
      "user:revoked",
    ]);
  });

  it("结果可为空且不改变原数组", () => {
    const onlyAdmin = makeCodes([["admin", "valid"]]);
    const filtered = filterInviteCodes(onlyAdmin, {
      hideAdmin: true,
      hideUsed: false,
      hideExpired: false,
      hideRevoked: false,
    });
    expect(filtered).toEqual([]);
    expect(onlyAdmin).toHaveLength(1);
  });
});

describe("isInviteCodeFilterActive", () => {
  it("任一开关开启即为激活", () => {
    expect(
      isInviteCodeFilterActive({
        hideAdmin: false,
        hideUsed: false,
        hideExpired: false,
        hideRevoked: false,
      }),
    ).toBe(false);
    expect(
      isInviteCodeFilterActive({
        hideAdmin: false,
        hideUsed: false,
        hideExpired: false,
        hideRevoked: true,
      }),
    ).toBe(true);
  });
});

describe("邀请好友筛选", () => {
  const friends = [
    makeFriend(1, { source: "user" }),
    makeFriend(2, { source: "admin" }),
    makeFriend(3, { source: "admin" }),
  ];

  it("统计系统邀请与用户邀请数量", () => {
    expect(getInvitedUserCounts([])).toEqual({ total: 0, admin: 0, user: 0 });
    expect(getInvitedUserCounts(friends)).toEqual({
      total: 3,
      admin: 2,
      user: 1,
    });
  });

  it("管理员存在系统邀请好友时默认隐藏", () => {
    expect(createDefaultInvitedUserFilters(friends, true)).toEqual({
      hideAdmin: true,
    });
    expect(createDefaultInvitedUserFilters(friends, false)).toEqual({
      hideAdmin: false,
    });
    expect(createDefaultInvitedUserFilters([friends[0]], true)).toEqual({
      hideAdmin: false,
    });
  });

  it("按筛选开关过滤好友并保持顺序", () => {
    expect(filterInvitedUsers(friends, { hideAdmin: false })).toEqual(friends);
    expect(filterInvitedUsers(friends, { hideAdmin: true })).toEqual([
      friends[0],
    ]);
  });
});

describe("分页工具", () => {
  it("每页默认 10 条", () => {
    expect(USER_INVITE_PAGE_SIZE).toBe(10);
  });

  it("计算总页数并至少为 1", () => {
    expect(getTotalPages(0, 10)).toBe(1);
    expect(getTotalPages(1, 10)).toBe(1);
    expect(getTotalPages(10, 10)).toBe(1);
    expect(getTotalPages(11, 10)).toBe(2);
    expect(getTotalPages(234, 10)).toBe(24);
  });

  it("夹紧越界页码", () => {
    expect(clampPage(0, 35, 10)).toBe(1);
    expect(clampPage(-3, 35, 10)).toBe(1);
    expect(clampPage(4, 35, 10)).toBe(4);
    expect(clampPage(99, 35, 10)).toBe(4);
    expect(clampPage(Number.NaN, 35, 10)).toBe(1);
    expect(clampPage(5, 0, 10)).toBe(1);
  });

  it("按页切片并返回校正后的页码", () => {
    const items = Array.from({ length: 35 }, (_, index) => index + 1);
    const first = paginateItems(items, 1, 10);
    expect(first.items).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(first.page).toBe(1);
    expect(first.total).toBe(35);
    expect(first.totalPages).toBe(4);

    const last = paginateItems(items, 4, 10);
    expect(last.items).toEqual([31, 32, 33, 34, 35]);

    const overflow = paginateItems(items, 99, 10);
    expect(overflow.page).toBe(4);
    expect(overflow.items).toEqual([31, 32, 33, 34, 35]);

    const empty = paginateItems([], 3, 10);
    expect(empty.items).toEqual([]);
    expect(empty.page).toBe(1);
    expect(empty.totalPages).toBe(1);
  });

  it("非法每页条数回退到默认值", () => {
    const result = paginateItems([1, 2, 3], 1, 0);
    expect(result.pageSize).toBe(USER_INVITE_PAGE_SIZE);
    expect(result.items).toEqual([1, 2, 3]);
  });

  it("筛选后总数变少时页码自动回落", () => {
    const filtered = Array.from({ length: 12 }, (_, index) => index);
    const result = paginateItems(filtered, 3, 10);
    expect(result.page).toBe(2);
    expect(result.items).toEqual([10, 11]);
  });
});
