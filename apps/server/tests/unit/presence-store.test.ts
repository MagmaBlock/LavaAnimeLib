import { describe, it, expect, beforeEach } from "vitest";
import {
  MAX_GUEST_SESSIONS_PER_IP,
  MAX_PRESENCE_SESSIONS,
  MAX_SESSIONS_PER_USER,
  PRESENCE_TTL_MS,
  listPresenceSessions,
  presenceSessionCount,
  removePresence,
  resetPresenceForTest,
  sweepExpiredPresence,
  touchPresence,
} from "../../services/v2/presence/store.js";

const BASE = 1_700_000_000_000;

function touch(
  sessionId: string,
  overrides: {
    userID?: number | null;
    deviceId?: string;
    ip?: string;
    now?: number;
    playing?: boolean;
    path?: string;
  } = {}
): void {
  touchPresence(
    {
      sessionId,
      deviceId: overrides.deviceId ?? "device-1",
      userID: overrides.userID === undefined ? 1 : overrides.userID,
      ip: overrides.ip ?? "127.0.0.1",
      page: {
        path: overrides.path ?? "/",
        animeId: null,
        episode: null,
      },
      playback:
        overrides.playing === undefined
          ? null
          : {
              animeId: 1,
              episode: "1",
              fileName: "ep01.mkv",
              currentTime: 10,
              duration: 100,
              playing: overrides.playing,
            },
    },
    overrides.now ?? BASE
  );
}

beforeEach(() => {
  resetPresenceForTest();
});

describe("touchPresence", () => {
  it("新会话写入内存，重复 sessionId 只更新不新增", () => {
    touch("session-aaaaaaaaaaaa");
    expect(presenceSessionCount()).toBe(1);

    touch("session-aaaaaaaaaaaa", { now: BASE + 1_000, playing: true });
    expect(presenceSessionCount()).toBe(1);

    const [session] = listPresenceSessions(BASE + 1_000);
    expect(session.lastSeenAt).toBe(BASE + 1_000);
    expect(session.playback?.playing).toBe(true);
  });

  it("登录后同一会话会从游客升级为登录用户", () => {
    touch("session-bbbbbbbbbbbb", { userID: null });
    expect(listPresenceSessions(BASE)[0].userID).toBeNull();

    touch("session-bbbbbbbbbbbb", { userID: 7, now: BASE + 1_000 });
    const [session] = listPresenceSessions(BASE + 1_000);
    expect(session.userID).toBe(7);
    expect(session.guestKey).toBeNull();
  });

  it("游客会生成稳定的 guestKey，登录用户不生成", () => {
    touch("session-guest-aaaaaaaa", { userID: null });
    touch("session-user-bbbbbbbb", { userID: 2 });

    const sessions = listPresenceSessions(BASE);
    const guest = sessions.find((session) => session.sessionId === "session-guest-aaaaaaaa");
    const user = sessions.find((session) => session.sessionId === "session-user-bbbbbbbb");

    expect(guest?.guestKey).toMatch(/^[a-f0-9]{32}$/);
    expect(user?.guestKey).toBeNull();
  });

  it("单用户会话数超过上限时淘汰该用户最旧的会话", () => {
    for (let i = 0; i < MAX_SESSIONS_PER_USER + 5; i += 1) {
      touch(`session-user-${String(i).padStart(6, "0")}`, {
        userID: 1,
        now: BASE + i * 1_000,
      });
    }

    expect(presenceSessionCount()).toBe(MAX_SESSIONS_PER_USER);
    const sessions = listPresenceSessions(BASE + (MAX_SESSIONS_PER_USER + 4) * 1_000);
    expect(sessions.some((session) => session.sessionId === "session-user-000000")).toBe(false);
    expect(
      sessions.some(
        (session) => session.sessionId === `session-user-${String(MAX_SESSIONS_PER_USER + 4).padStart(6, "0")}`
      )
    ).toBe(true);
  });

  it("同一游客会话数超过上限时淘汰最旧", () => {
    for (let i = 0; i < MAX_GUEST_SESSIONS_PER_IP + 3; i += 1) {
      touch(`session-guest-${String(i).padStart(5, "0")}`, {
        userID: null,
        deviceId: "shared-device",
        ip: "10.0.0.1",
        now: BASE + i * 1_000,
      });
    }

    expect(presenceSessionCount()).toBe(MAX_GUEST_SESSIONS_PER_IP);
  });

  it("全局会话数不会超过硬上限", () => {
    const total = MAX_PRESENCE_SESSIONS + 5;
    for (let i = 0; i < total; i += 1) {
      touch(`session-global-${String(i).padStart(7, "0")}`, {
        userID: i + 1,
        deviceId: `device-${i}`,
        now: BASE + i * 1_000,
      });
    }

    expect(presenceSessionCount()).toBe(MAX_PRESENCE_SESSIONS);
  });
});

describe("removePresence", () => {
  it("本人可以删除自己的会话", () => {
    touch("session-cccccccccccc", { userID: 3 });
    expect(removePresence("session-cccccccccccc", 3)).toBe(true);
    expect(presenceSessionCount()).toBe(0);
  });

  it("不能删除其他登录用户的会话", () => {
    touch("session-dddddddddddd", { userID: 3 });
    expect(removePresence("session-dddddddddddd", 4)).toBe(false);
    expect(removePresence("session-dddddddddddd", null)).toBe(false);
    expect(presenceSessionCount()).toBe(1);
  });

  it("游客会话可以凭 sessionId 删除", () => {
    touch("session-eeeeeeeeeeee", { userID: null });
    expect(removePresence("session-eeeeeeeeeeee", null)).toBe(true);
    expect(presenceSessionCount()).toBe(0);
  });
});

describe("TTL 与清理", () => {
  it("listPresenceSessions 只返回 TTL 内的会话", () => {
    touch("session-old-aaaaaaaa", { now: BASE });
    touch("session-new-bbbbbbbb", { now: BASE + PRESENCE_TTL_MS });

    const alive = listPresenceSessions(BASE + PRESENCE_TTL_MS + 1);
    expect(alive.map((session) => session.sessionId)).toEqual(["session-new-bbbbbbbb"]);
  });

  it("sweepExpiredPresence 删除过期会话并返回数量", () => {
    touch("session-a-aaaaaaaaaaaa", { now: BASE });
    touch("session-b-bbbbbbbbbbbb", { now: BASE + PRESENCE_TTL_MS + 1 });

    expect(sweepExpiredPresence(BASE + PRESENCE_TTL_MS + 1)).toBe(1);
    expect(presenceSessionCount()).toBe(1);
  });

  it("resetPresenceForTest 清空全部会话", () => {
    touch("session-a-aaaaaaaaaaaa");
    resetPresenceForTest();
    expect(presenceSessionCount()).toBe(0);
  });
});
