import type {
  InviteCodeSource,
  InviteCodeStatus,
  InvitedUserItem,
  UserInviteCodeItem,
} from "@lavaanime/shared";

export const USER_INVITE_PAGE_SIZE = 10;

export type InviteCodeStatusFilter = "all" | InviteCodeStatus;
export type InviteCodeSourceFilter = "all" | InviteCodeSource;

export interface InviteCodeFilterState {
  status: InviteCodeStatusFilter;
  source: InviteCodeSourceFilter;
  keyword: string;
}

export interface InviteCodeFilterCounts {
  total: number;
  admin: number;
  user: number;
  valid: number;
  used: number;
  expired: number;
  revoked: number;
}

export function getInviteCodeCounts(
  codes: readonly UserInviteCodeItem[],
): InviteCodeFilterCounts {
  const counts: InviteCodeFilterCounts = {
    total: codes.length,
    admin: 0,
    user: 0,
    valid: 0,
    used: 0,
    expired: 0,
    revoked: 0,
  };
  for (const item of codes) {
    if (item.source === "admin") counts.admin += 1;
    else counts.user += 1;
    counts[item.status] += 1;
  }
  return counts;
}

export function createAllInviteCodeFilters(): InviteCodeFilterState {
  return { status: "all", source: "all", keyword: "" };
}

export function createDefaultInviteCodeFilters(
  codes: readonly UserInviteCodeItem[],
  isAdmin: boolean,
): InviteCodeFilterState {
  const hasAdminCodes = codes.some((item) => item.source === "admin");
  return {
    status: "all",
    source: isAdmin && hasAdminCodes ? "user" : "all",
    keyword: "",
  };
}

export function normalizeInviteKeyword(keyword: string): string {
  return (keyword ?? "").trim().toLowerCase();
}

export function isInviteCodeFilterActive(
  filters: InviteCodeFilterState,
): boolean {
  return (
    filters.status !== "all" ||
    filters.source !== "all" ||
    normalizeInviteKeyword(filters.keyword).length > 0
  );
}

export function filterInviteCodes(
  codes: readonly UserInviteCodeItem[],
  filters: InviteCodeFilterState,
): UserInviteCodeItem[] {
  const keyword = normalizeInviteKeyword(filters.keyword);
  return codes.filter((item) => {
    if (filters.status !== "all" && item.status !== filters.status) {
      return false;
    }
    if (filters.source !== "all" && item.source !== filters.source) {
      return false;
    }
    if (!keyword) return true;
    return (
      item.code.toLowerCase().includes(keyword) ||
      (item.usedBy?.name.toLowerCase().includes(keyword) ?? false)
    );
  });
}

export type InvitedUserSourceFilter = "all" | InviteCodeSource;

export interface InvitedUserFilterState {
  source: InvitedUserSourceFilter;
  keyword: string;
}

export interface InvitedUserFilterCounts {
  total: number;
  admin: number;
  user: number;
}

export function getInvitedUserCounts(
  users: readonly InvitedUserItem[],
): InvitedUserFilterCounts {
  const counts: InvitedUserFilterCounts = {
    total: users.length,
    admin: 0,
    user: 0,
  };
  for (const userItem of users) {
    if (userItem.source === "admin") counts.admin += 1;
    else counts.user += 1;
  }
  return counts;
}

export function createAllInvitedUserFilters(): InvitedUserFilterState {
  return { source: "all", keyword: "" };
}

export function createDefaultInvitedUserFilters(
  users: readonly InvitedUserItem[],
  isAdmin: boolean,
): InvitedUserFilterState {
  const hasAdminUsers = users.some((item) => item.source === "admin");
  return {
    source: isAdmin && hasAdminUsers ? "user" : "all",
    keyword: "",
  };
}

export function isInvitedUserFilterActive(
  filters: InvitedUserFilterState,
): boolean {
  return (
    filters.source !== "all" ||
    normalizeInviteKeyword(filters.keyword).length > 0
  );
}

export function filterInvitedUsers(
  users: readonly InvitedUserItem[],
  filters: InvitedUserFilterState,
): InvitedUserItem[] {
  const keyword = normalizeInviteKeyword(filters.keyword);
  return users.filter((item) => {
    if (filters.source !== "all" && item.source !== filters.source) {
      return false;
    }
    if (!keyword) return true;
    return (
      item.name.toLowerCase().includes(keyword) ||
      item.inviteCode.toLowerCase().includes(keyword)
    );
  });
}

export interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function normalizePageSize(pageSize: number): number {
  if (!Number.isFinite(pageSize)) return USER_INVITE_PAGE_SIZE;
  const normalized = Math.trunc(pageSize);
  return normalized > 0 ? normalized : USER_INVITE_PAGE_SIZE;
}

export function getTotalPages(totalItems: number, pageSize: number): number {
  const size = normalizePageSize(pageSize);
  const total = Math.max(0, Math.trunc(Number(totalItems) || 0));
  return Math.max(1, Math.ceil(total / size));
}

export function clampPage(
  page: number,
  totalItems: number,
  pageSize: number,
): number {
  const totalPages = getTotalPages(totalItems, pageSize);
  const requested = Number.isFinite(page) ? Math.trunc(page) : 1;
  return Math.min(Math.max(requested, 1), totalPages);
}

export function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize: number = USER_INVITE_PAGE_SIZE,
): PagedResult<T> {
  const size = normalizePageSize(pageSize);
  const total = items.length;
  const totalPages = getTotalPages(total, size);
  const safePage = clampPage(page, total, size);
  const start = (safePage - 1) * size;
  return {
    items: items.slice(start, start + size),
    page: safePage,
    pageSize: size,
    total,
    totalPages,
  };
}
