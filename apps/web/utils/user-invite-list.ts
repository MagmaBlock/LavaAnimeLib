import type {
  InvitedUserItem,
  UserInviteCodeItem,
} from "@lavaanime/shared";

export const USER_INVITE_PAGE_SIZE = 10;

export interface InviteCodeFilterState {
  hideAdmin: boolean;
  hideUsed: boolean;
  hideExpired: boolean;
  hideRevoked: boolean;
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

export function createDefaultInviteCodeFilters(
  codes: readonly UserInviteCodeItem[],
  isAdmin: boolean,
): InviteCodeFilterState {
  const hasAdminCodes = codes.some((item) => item.source === "admin");
  return {
    hideAdmin: isAdmin && hasAdminCodes,
    hideUsed: false,
    hideExpired: false,
    hideRevoked: false,
  };
}

export function isInviteCodeFilterActive(
  filters: InviteCodeFilterState,
): boolean {
  return (
    filters.hideAdmin ||
    filters.hideUsed ||
    filters.hideExpired ||
    filters.hideRevoked
  );
}

export function filterInviteCodes(
  codes: readonly UserInviteCodeItem[],
  filters: InviteCodeFilterState,
): UserInviteCodeItem[] {
  return codes.filter((item) => {
    if (filters.hideAdmin && item.source === "admin") return false;
    if (filters.hideUsed && item.status === "used") return false;
    if (filters.hideExpired && item.status === "expired") return false;
    if (filters.hideRevoked && item.status === "revoked") return false;
    return true;
  });
}

export interface InvitedUserFilterState {
  hideAdmin: boolean;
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

export function createDefaultInvitedUserFilters(
  users: readonly InvitedUserItem[],
  isAdmin: boolean,
): InvitedUserFilterState {
  const hasAdminUsers = users.some((item) => item.source === "admin");
  return { hideAdmin: isAdmin && hasAdminUsers };
}

export function filterInvitedUsers(
  users: readonly InvitedUserItem[],
  filters: InvitedUserFilterState,
): InvitedUserItem[] {
  if (!filters.hideAdmin) return [...users];
  return users.filter((item) => item.source !== "admin");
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
