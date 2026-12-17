import { describe, expect, it } from "vitest";
import type {
  InviteCodeStatus,
  InvitedUserItem,
  UserInviteCodeItem,
} from "@lavaanime/shared";
import {
  USER_INVITE_PAGE_SIZE,
  clampPage,
  createAllInviteCodeFilters,
  createAllInvitedUserFilters,
  createDefaultInviteCodeFilters,
  createDefaultInvitedUserFilters,
  filterInviteCodes,
  filterInvitedUsers,
  getInviteCodeCounts,
  getInvitedUserCounts,
  getTotalPages,
  isInviteCodeFilterActive,
  isInvitedUserFilterActive,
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

type InviteCodeSource = UserInviteCodeItem["source"];

function makeCodes(
  spec: Array<[InviteCodeSource, InviteCodeStatus]>,
): UserInviteCodeItem[] {
  return spec.map(([source, status], index) =>
    makeCode(index, { source, status }),
  );
}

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
  it("管理员存在系统码时默认筛选自助生成", () => {
    const codes = makeCodes([
      ["admin", "valid"],
      ["user", "valid"],
    ]);
    expect(createDefaultInviteCodeFilters(codes, true)).toEqual({
      status: "all",
      source: "user",
      keyword: "",
    });
  });

  it("管理员没有系统码时默认全部来源", () => {
    const codes = makeCodes([["user", "valid"]]);
    expect(createDefaultInviteCodeFilters(codes, true)).toEqual({
      status: "all",
      source: "all",
      keyword: "",
    });
  });

  it("普通用户即使存在系统码也默认全部来源", () => {
    const codes = makeCodes([["admin", "valid"]]);
    expect(createDefaultInviteCodeFilters(codes, false)).toEqual({
      status: "all",
      source: "all",
      keyword: "",
    });
  });

  it("清空筛选为全部状态 / 全部来源 / 空关键词", () => {
    expect(createAllInviteCodeFilters()).toEqual({
      status: "all",
      source: "all",
      keyword: "",
    });
  });
});

describe("filterInviteCodes", () => {
  const codes = [
    makeCode(0, { code: "SYSVALID", source: "admin", status: "valid" }),
    makeCode(1, { code: "SYSUSED", source: "admin", status: "used" }),
    makeCode(2, { code: "SYSEXPIRED", source: "admin", status: "expired" }),
    makeCode(3, { code: "SYSREVOKED", source: "admin", status: "revoked" }),
    makeCode(4, {
      code: "USRVALID",
      source: "user",
      status: "valid",
      usedBy: null,
    }),
    makeCode(5, {
      code: "USRUSED",
      source: "user",
      status: "used",
      usedBy: { id: 11, name: "Alice" },
    }),
    makeCode(6, { code: "USREXPIRED", source: "user", status: "expired" }),
    makeCode(7, {
      code: "USRREVOKED",
      source: "user",
      status: "revoked",
      usedBy: { id: 12, name: "小明" },
    }),
  ];

  it("全部条件时返回全部邀请码并保持顺序", () => {
    const filtered = filterInviteCodes(codes, createAllInviteCodeFilters());
    expect(filtered).toHaveLength(8);
    expect(filtered.map((item) => item.code)).toEqual(
      codes.map((item) => item.code),
    );
  });

  it("按状态筛选", () => {
    expect(
      filterInviteCodes(codes, {
        status: "used",
        source: "all",
        keyword: "",
      }).map((item) => item.code),
    ).toEqual(["SYSUSED", "USRUSED"]);
    expect(
      filterInviteCodes(codes, {
        status: "expired",
        source: "all",
        keyword: "",
      }).map((item) => item.code),
    ).toEqual(["SYSEXPIRED", "USREXPIRED"]);
  });

  it("按来源筛选", () => {
    const userCodes = filterInviteCodes(codes, {
      status: "all",
      source: "user",
      keyword: "",
    });
    expect(userCodes).toHaveLength(4);
    expect(userCodes.every((item) => item.source === "user")).toBe(true);

    const adminCodes = filterInviteCodes(codes, {
      status: "all",
      source: "admin",
      keyword: "",
    });
    expect(adminCodes).toHaveLength(4);
    expect(adminCodes.every((item) => item.source === "admin")).toBe(true);
  });

  it("状态与来源组合生效", () => {
    const filtered = filterInviteCodes(codes, {
      status: "valid",
      source: "user",
      keyword: "",
    });
    expect(filtered.map((item) => item.code)).toEqual(["USRVALID"]);

    const empty = filterInviteCodes(codes, {
      status: "valid",
      source: "admin",
      keyword: "not-exist",
    });
    expect(empty).toEqual([]);
  });

  it("关键词按邀请码或使用人昵称搜索且大小写不敏感", () => {
    expect(
      filterInviteCodes(codes, {
        status: "all",
        source: "all",
        keyword: "usrused",
      }).map((item) => item.code),
    ).toEqual(["USRUSED"]);

    expect(
      filterInviteCodes(codes, {
        status: "all",
        source: "all",
        keyword: "alice",
      }).map((item) => item.code),
    ).toEqual(["USRUSED"]);

    expect(
      filterInviteCodes(codes, {
        status: "all",
        source: "all",
        keyword: "  ALICE  ",
      }).map((item) => item.code),
    ).toEqual(["USRUSED"]);

    expect(
      filterInviteCodes(codes, {
        status: "all",
        source: "all",
        keyword: "小明",
      }).map((item) => item.code),
    ).toEqual(["USRREVOKED"]);
  });

  it("关键词与状态、来源组合筛选", () => {
    expect(
      filterInviteCodes(codes, {
        status: "used",
        source: "user",
        keyword: "alice",
      }).map((item) => item.code),
    ).toEqual(["USRUSED"]);
    expect(
      filterInviteCodes(codes, {
        status: "valid",
        source: "user",
        keyword: "alice",
      }),
    ).toEqual([]);
  });

  it("结果可为空且不改变原数组", () => {
    const onlyAdmin = makeCodes([["admin", "valid"]]);
    const filtered = filterInviteCodes(onlyAdmin, {
      status: "all",
      source: "user",
      keyword: "",
    });
    expect(filtered).toEqual([]);
    expect(onlyAdmin).toHaveLength(1);
  });
});

describe("isInviteCodeFilterActive", () => {
  it("全部条件且无关键词时未激活", () => {
    expect(isInviteCodeFilterActive(createAllInviteCodeFilters())).toBe(false);
    expect(
      isInviteCodeFilterActive({
        status: "all",
        source: "all",
        keyword: "   ",
      }),
    ).toBe(false);
  });

  it("任一筛选条件非全部或关键词非空时激活", () => {
    expect(
      isInviteCodeFilterActive({
        status: "valid",
        source: "all",
        keyword: "",
      }),
    ).toBe(true);
    expect(
      isInviteCodeFilterActive({
        status: "all",
        source: "user",
        keyword: "",
      }),
    ).toBe(true);
    expect(
      isInviteCodeFilterActive({
        status: "all",
        source: "all",
        keyword: "abc",
      }),
    ).toBe(true);
  });
});

describe("邀请好友筛选", () => {
  const friends = [
    makeFriend(1, { name: "Alice", inviteCode: "USER01", source: "user" }),
    makeFriend(2, { name: "Bob", inviteCode: "SYS01", source: "admin" }),
    makeFriend(3, { name: "小明", inviteCode: "SYS02", source: "admin" }),
  ];

  it("统计系统邀请与用户邀请数量", () => {
    expect(getInvitedUserCounts([])).toEqual({ total: 0, admin: 0, user: 0 });
    expect(getInvitedUserCounts(friends)).toEqual({
      total: 3,
      admin: 2,
      user: 1,
    });
  });

  it("管理员存在系统邀请好友时默认筛选自助邀请", () => {
    expect(createDefaultInvitedUserFilters(friends, true)).toEqual({
      source: "user",
      keyword: "",
    });
    expect(createDefaultInvitedUserFilters(friends, false)).toEqual({
      source: "all",
      keyword: "",
    });
    expect(createDefaultInvitedUserFilters([friends[0]], true)).toEqual({
      source: "all",
      keyword: "",
    });
    expect(createAllInvitedUserFilters()).toEqual({
      source: "all",
      keyword: "",
    });
  });

  it("按来源筛选好友并保持顺序", () => {
    expect(
      filterInvitedUsers(friends, { source: "all", keyword: "" }),
    ).toEqual(friends);
    expect(
      filterInvitedUsers(friends, { source: "user", keyword: "" }),
    ).toEqual([friends[0]]);
    expect(
      filterInvitedUsers(friends, { source: "admin", keyword: "" }),
    ).toEqual([friends[1], friends[2]]);
  });

  it("关键词按昵称或邀请码搜索且大小写不敏感", () => {
    expect(
      filterInvitedUsers(friends, { source: "all", keyword: "alice" }),
    ).toEqual([friends[0]]);
    expect(
      filterInvitedUsers(friends, { source: "all", keyword: "  SYS  " }),
    ).toEqual([friends[1], friends[2]]);
    expect(
      filterInvitedUsers(friends, { source: "all", keyword: "小明" }),
    ).toEqual([friends[2]]);
    expect(
      filterInvitedUsers(friends, { source: "all", keyword: "不存在" }),
    ).toEqual([]);
  });

  it("来源与关键词组合生效且不修改原数组", () => {
    expect(
      filterInvitedUsers(friends, { source: "user", keyword: "SYS" }),
    ).toEqual([]);
    expect(
      filterInvitedUsers(friends, { source: "admin", keyword: "sys02" }),
    ).toEqual([friends[2]]);
    expect(friends).toHaveLength(3);
  });

  it("判断好友筛选是否激活", () => {
    expect(isInvitedUserFilterActive(createAllInvitedUserFilters())).toBe(false);
    expect(
      isInvitedUserFilterActive({ source: "all", keyword: "  " }),
    ).toBe(false);
    expect(
      isInvitedUserFilterActive({ source: "user", keyword: "" }),
    ).toBe(true);
    expect(
      isInvitedUserFilterActive({ source: "all", keyword: "alice" }),
    ).toBe(true);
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
