import { createHash } from "node:crypto";

export type PresenceStatus = "playing" | "paused" | "browsing";

export interface PlaybackSnapshot {
  animeId: number;
  episode: string | null;
  fileName: string | null;
  /** 秒 */
  currentTime: number | null;
  /** 秒 */
  duration: number | null;
  playing: boolean;
}

export interface PresencePage {
  path: string;
  animeId: number | null;
  episode: string | null;
}

export interface PresenceSession {
  /** 单标签页唯一 ID，客户端生成 */
  sessionId: string;
  /** 同浏览器跨标签页共享的 ID */
  deviceId: string;
  /** null 表示未登录游客 */
  userID: number | null;
  /** 游客去重键：sha256(ip + deviceId)，登录用户为 null */
  guestKey: string | null;
  page: PresencePage;
  playback: PlaybackSnapshot | null;
  firstSeenAt: number;
  lastSeenAt: number;
}

/** 超过这个时长没有心跳即判定离线（2.5 个心跳周期） */
export const PRESENCE_TTL_MS = 75_000;
/** 全局会话硬上限，防止恶意刷接口把内存撑爆 */
export const MAX_PRESENCE_SESSIONS = 2000;
/** 单个登录用户最多保留的标签页会话数 */
export const MAX_SESSIONS_PER_USER = 20;
/** 同一个游客（IP + deviceId）最多保留的标签页会话数 */
export const MAX_GUEST_SESSIONS_PER_IP = 20;

const sessions = new Map<string, PresenceSession>();

export interface TouchPresenceInput {
  sessionId: string;
  deviceId: string;
  userID: number | null;
  ip: string;
  page?: PresencePage;
  playback?: PlaybackSnapshot | null;
}

export function guestKeyFor(ip: string, deviceId: string): string {
  return createHash("sha256").update(`${ip}|${deviceId}`).digest("hex").slice(0, 32);
}

function countSessions(predicate: (session: PresenceSession) => boolean): number {
  let total = 0;
  for (const session of sessions.values()) {
    if (predicate(session)) total += 1;
  }
  return total;
}

function evictOldest(predicate: (session: PresenceSession) => boolean): boolean {
  let oldest: PresenceSession | null = null;
  for (const session of sessions.values()) {
    if (!predicate(session)) continue;
    if (!oldest || session.lastSeenAt < oldest.lastSeenAt) oldest = session;
  }
  if (!oldest) return false;
  sessions.delete(oldest.sessionId);
  return true;
}

/**
 * 写入/刷新一个会话。只操作内存，O(1)；达到上限时才做一次 O(n) 淘汰。
 * 返回是否被接受（当前实现总是接受，保留返回值便于以后加限流）。
 */
export function touchPresence(input: TouchPresenceInput, now = Date.now()): boolean {
  const existing = sessions.get(input.sessionId);
  const guestKey = input.userID === null ? guestKeyFor(input.ip, input.deviceId) : null;

  if (existing) {
    existing.userID = input.userID;
    existing.deviceId = input.deviceId;
    existing.guestKey = guestKey;
    if (input.page) existing.page = input.page;
    if (input.playback !== undefined) existing.playback = input.playback;
    existing.lastSeenAt = now;
    return true;
  }

  if (input.userID !== null) {
    if (countSessions((s) => s.userID === input.userID) >= MAX_SESSIONS_PER_USER) {
      evictOldest((s) => s.userID === input.userID);
    }
  } else if (
    countSessions((s) => s.userID === null && s.guestKey === guestKey) >=
    MAX_GUEST_SESSIONS_PER_IP
  ) {
    evictOldest((s) => s.userID === null && s.guestKey === guestKey);
  }

  if (sessions.size >= MAX_PRESENCE_SESSIONS) {
    evictOldest(() => true);
  }

  sessions.set(input.sessionId, {
    sessionId: input.sessionId,
    deviceId: input.deviceId,
    userID: input.userID,
    guestKey,
    page: input.page ?? { path: "/", animeId: null, episode: null },
    playback: input.playback ?? null,
    firstSeenAt: now,
    lastSeenAt: now,
  });
  return true;
}

/**
 * 主动下线。登录用户的会话只能被本人（或游客会话）删除，
 * 避免拿到别人的 sessionId 就能踢人。
 */
export function removePresence(sessionId: string, userID: number | null): boolean {
  const session = sessions.get(sessionId);
  if (!session) return false;
  if (session.userID !== null && session.userID !== userID) return false;
  sessions.delete(sessionId);
  return true;
}

/** 返回仍然在 TTL 内的会话快照（浅拷贝，调用方不应修改）。 */
export function listPresenceSessions(
  now = Date.now(),
  ttlMs = PRESENCE_TTL_MS
): PresenceSession[] {
  const alive: PresenceSession[] = [];
  for (const session of sessions.values()) {
    if (now - session.lastSeenAt <= ttlMs) alive.push(session);
  }
  return alive;
}

/** 清理过期会话，返回删除数量。由 30s 定时器调用，也可在测试里直接调用。 */
export function sweepExpiredPresence(
  now = Date.now(),
  ttlMs = PRESENCE_TTL_MS
): number {
  let removed = 0;
  for (const [sessionId, session] of sessions) {
    if (now - session.lastSeenAt > ttlMs) {
      sessions.delete(sessionId);
      removed += 1;
    }
  }
  return removed;
}

export function presenceSessionCount(): number {
  return sessions.size;
}

export function resetPresenceForTest(): void {
  sessions.clear();
}
