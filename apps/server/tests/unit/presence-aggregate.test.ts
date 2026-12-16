import { describe, it, expect } from "vitest";
import {
  aggregatePresenceSessions,
  pageLabelForPath,
  presenceStatusOf,
  toPublicSummary,
} from "../../services/v2/presence/aggregate.js";
import type { PresenceSession } from "../../services/v2/presence/store.js";

const NOW = 1_700_000_000_000;

function makeSession(overrides: Partial<PresenceSession> = {}): PresenceSession {
  return {
    sessionId: "session-default",
    deviceId: "device-default",
    userID: 1,
    guestKey: null,
    page: { path: "/", animeId: null, episode: null },
    playback: null,
    firstSeenAt: NOW - 10_000,
    lastSeenAt: NOW,
    ...overrides,
  };
}

function playing(animeId: number, playing = true) {
  return {
    animeId,
    episode: "5",
    fileName: "ep05.mkv",
    currentTime: 120,
    duration: 1440,
    playing,
  };
}

describe("presenceStatusOf", () => {
  it("没有播放状态时是浏览中", () => {
    expect(presenceStatusOf(makeSession())).toBe("browsing");
  });

  it("playing=true 是播放中，false 是暂停中", () => {
    expect(presenceStatusOf(makeSession({ playback: playing(1, true) }))).toBe("playing");
    expect(presenceStatusOf(makeSession({ playback: playing(1, false) }))).toBe("paused");
  });
});

describe("aggregatePresenceSessions", () => {
  it("空集合返回全零", () => {
    const result = aggregatePresenceSessions([]);
    expect(result.users).toEqual([]);
    expect(result.guests).toBe(0);
    expect(result.sessions).toBe(0);
    expect(result.playingUsers).toBe(0);
    expect(result.activeAnimeIds).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("同一用户的播放会话与浏览会话合并成一行，优先展示播放中", () => {
    const result = aggregatePresenceSessions([
      makeSession({
        sessionId: "tab-browse",
        deviceId: "d1",
        playback: null,
        page: { path: "/anime-index", animeId: null, episode: null },
        lastSeenAt: NOW,
      }),
      makeSession({
        sessionId: "tab-play",
        deviceId: "d1",
        playback: playing(123),
        page: { path: "/anime/123", animeId: 123, episode: "5" },
        lastSeenAt: NOW - 5_000,
      }),
    ]);

    expect(result.users).toHaveLength(1);
    expect(result.users[0]).toMatchObject({
      userId: 1,
      status: "playing",
      sessionCount: 2,
      deviceCount: 1,
      lastSeenAt: NOW,
    });
    expect(result.users[0].playback?.animeId).toBe(123);
    expect(result.playingUsers).toBe(1);
    expect(result.activeAnimeIds).toEqual([123]);
  });

  it("同一用户两台设备时 deviceCount 为 2", () => {
    const result = aggregatePresenceSessions([
      makeSession({ sessionId: "s1", deviceId: "d1" }),
      makeSession({ sessionId: "s2", deviceId: "d2" }),
    ]);

    expect(result.users).toHaveLength(1);
    expect(result.users[0].sessionCount).toBe(2);
    expect(result.users[0].deviceCount).toBe(2);
  });

  it("排序为播放中 > 暂停中 > 浏览中，同状态按最近活跃倒序", () => {
    const result = aggregatePresenceSessions([
      makeSession({ sessionId: "browse-old", userID: 1, lastSeenAt: NOW - 30_000 }),
      makeSession({ sessionId: "browse-new", userID: 2, lastSeenAt: NOW - 1_000 }),
      makeSession({
        sessionId: "pause",
        userID: 3,
        playback: playing(9, false),
        lastSeenAt: NOW - 20_000,
      }),
      makeSession({
        sessionId: "play",
        userID: 4,
        playback: playing(8, true),
        lastSeenAt: NOW - 40_000,
      }),
    ]);

    expect(result.users.map((user) => user.userId)).toEqual([4, 3, 2, 1]);
    expect(result.users.map((user) => user.status)).toEqual([
      "playing",
      "paused",
      "browsing",
      "browsing",
    ]);
  });

  it("游客按 guestKey 去重且不进入名单", () => {
    const result = aggregatePresenceSessions([
      makeSession({ sessionId: "g1", userID: null, guestKey: "guest-a", deviceId: "d1" }),
      makeSession({ sessionId: "g2", userID: null, guestKey: "guest-a", deviceId: "d1" }),
      makeSession({ sessionId: "g3", userID: null, guestKey: "guest-b", deviceId: "d2" }),
    ]);

    expect(result.users).toHaveLength(0);
    expect(result.guests).toBe(2);
    expect(result.sessions).toBe(3);
    expect(result.total).toBe(2);
  });

  it("activeAnimeIds 去重且只统计播放中的会话", () => {
    const result = aggregatePresenceSessions([
      makeSession({ sessionId: "a", userID: 1, playback: playing(10, true) }),
      makeSession({ sessionId: "b", userID: 2, playback: playing(10, true) }),
      makeSession({ sessionId: "c", userID: 3, playback: playing(11, false) }),
    ]);

    expect(result.activeAnimeIds).toEqual([10]);
    expect(result.playingUsers).toBe(2);
  });

  it("toPublicSummary 只暴露脱敏数字", () => {
    const aggregate = aggregatePresenceSessions([
      makeSession({ sessionId: "a", userID: 1, playback: playing(1, true) }),
      makeSession({ sessionId: "g", userID: null, guestKey: "guest-a" }),
    ]);

    expect(toPublicSummary(aggregate)).toEqual({ online: 2, playing: 1 });
  });
});

describe("pageLabelForPath", () => {
  it.each([
    ["/", "首页"],
    ["/anime/123", "番剧详情"],
    ["/anime/123?episode=5", "番剧详情"],
    ["/anime-index", "番剧索引"],
    ["/search?q=test", "搜索"],
    ["/user/history", "个人中心"],
    ["/user/invite", "邀请好友"],
    ["/user/invite?tab=codes", "邀请好友"],
    ["/bangumi-wiki/character/1", "番剧维基"],
    ["/help", "帮助"],
    ["/about/update", "关于"],
    ["/unknown-page", "其他页面"],
    ["", "首页"],
  ])("%s → %s", (path, label) => {
    expect(pageLabelForPath(path)).toBe(label);
  });
});
