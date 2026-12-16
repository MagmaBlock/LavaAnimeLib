import type {
  PlaybackSnapshot,
  PresencePage,
  PresenceSession,
  PresenceStatus,
} from "./store.js";

export interface AggregatedPresenceUser {
  userId: number;
  status: PresenceStatus;
  playback: PlaybackSnapshot | null;
  page: PresencePage;
  sessionCount: number;
  deviceCount: number;
  lastSeenAt: number;
}

export interface PresenceAggregate {
  users: AggregatedPresenceUser[];
  /** 去重后的游客数（只给数字，不含任何浏览内容） */
  guests: number;
  /** 原始标签页会话数 */
  sessions: number;
  /** 至少有一个会话在播放的登录用户数 */
  playingUsers: number;
  /** 当前有人正在播放的不同番剧 ID */
  activeAnimeIds: number[];
  /** 在线总人数 = 登录用户 + 游客 */
  total: number;
}

const STATUS_RANK: Record<PresenceStatus, number> = {
  playing: 3,
  paused: 2,
  browsing: 1,
};

const PAGE_LABELS: Array<[RegExp, string]> = [
  [/^\/$/, "首页"],
  [/^\/anime-index/, "番剧索引"],
  [/^\/airing-schedule/, "新番时间表"],
  [/^\/anime\/[^/]+/, "番剧详情"],
  [/^\/search/, "搜索"],
  [/^\/user\/invite/, "邀请好友"],
  [/^\/user/, "个人中心"],
  [/^\/bangumi-wiki/, "番剧维基"],
  [/^\/help/, "帮助"],
  [/^\/about/, "关于"],
  [/^\/admin/, "管理后台"],
];

/** 把用户传入的路径映射成固定中文标签，绝不原样回显。 */
export function pageLabelForPath(path: string): string {
  const clean = path.split(/[?#]/, 1)[0] || "/";
  for (const [pattern, label] of PAGE_LABELS) {
    if (pattern.test(clean)) return label;
  }
  return "其他页面";
}

export function presenceStatusOf(session: PresenceSession): PresenceStatus {
  if (!session.playback) return "browsing";
  return session.playback.playing ? "playing" : "paused";
}

/**
 * 按用户聚合会话。入参应已经过 TTL 过滤（见 store.listPresenceSessions）。
 * 纯函数，不依赖数据库与时间，方便单测。
 */
export function aggregatePresenceSessions(
  sessions: PresenceSession[]
): PresenceAggregate {
  const byUser = new Map<number, PresenceSession[]>();
  const guestKeys = new Set<string>();

  for (const session of sessions) {
    if (session.userID === null) {
      guestKeys.add(session.guestKey ?? session.deviceId);
      continue;
    }
    const list = byUser.get(session.userID);
    if (list) list.push(session);
    else byUser.set(session.userID, [session]);
  }

  const users: AggregatedPresenceUser[] = [];

  for (const [userId, list] of byUser) {
    // 代表会话：播放中 > 暂停中 > 浏览中；同状态取最近活跃
    let representative = list[0];
    for (const session of list) {
      const diff =
        STATUS_RANK[presenceStatusOf(session)] -
        STATUS_RANK[presenceStatusOf(representative)];
      if (diff > 0 || (diff === 0 && session.lastSeenAt > representative.lastSeenAt)) {
        representative = session;
      }
    }

    let lastSeenAt = 0;
    const devices = new Set<string>();
    for (const session of list) {
      if (session.lastSeenAt > lastSeenAt) lastSeenAt = session.lastSeenAt;
      devices.add(session.deviceId);
    }

    users.push({
      userId,
      status: presenceStatusOf(representative),
      playback: representative.playback,
      page: representative.page,
      sessionCount: list.length,
      deviceCount: devices.size,
      lastSeenAt,
    });
  }

  users.sort((a, b) => {
    const diff = STATUS_RANK[b.status] - STATUS_RANK[a.status];
    return diff !== 0 ? diff : b.lastSeenAt - a.lastSeenAt;
  });

  const playing = users.filter((user) => user.status === "playing");
  const activeAnimeIds = new Set<number>();
  for (const user of playing) {
    if (user.playback) activeAnimeIds.add(user.playback.animeId);
  }

  return {
    users,
    guests: guestKeys.size,
    sessions: sessions.length,
    playingUsers: playing.length,
    activeAnimeIds: [...activeAnimeIds],
    total: users.length + guestKeys.size,
  };
}

/**
 * 面向普通用户的脱敏聚合，后续开放「N 人在线」时直接复用，无需改存储模型。
 */
export function toPublicSummary(aggregate: PresenceAggregate): {
  online: number;
  playing: number;
} {
  return {
    online: aggregate.total,
    playing: aggregate.playingUsers,
  };
}
