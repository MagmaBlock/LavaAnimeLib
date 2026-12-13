import { inArray } from "drizzle-orm";
import type {
  PresencePlaybackInfo,
  PresenceSummary,
  PresenceUserItem,
  PresenceUserListData,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { findUsersByIDs } from "../user/user.js";
import { aggregatePresenceSessions, pageLabelForPath } from "./aggregate.js";
import { getPresencePeaks } from "./history.js";
import { PRESENCE_TTL_MS, listPresenceSessions } from "./store.js";

interface AnimeBrief {
  id: number;
  title: string | null;
  name: string;
  poster: string | null;
}

const UNKNOWN_ANIME_TITLE = "未知番剧";

async function loadAnimeBriefs(ids: number[]): Promise<Map<number, AnimeBrief>> {
  const result = new Map<number, AnimeBrief>();
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (unique.length === 0) return result;

  const rows = await db
    .select({
      id: anime.id,
      title: anime.title,
      name: anime.name,
      poster: anime.poster,
    })
    .from(anime)
    .where(inArray(anime.id, unique));

  for (const row of rows) result.set(row.id, row);
  return result;
}

export async function getPresenceSummary(now: Date = new Date()): Promise<PresenceSummary> {
  const aggregate = aggregatePresenceSessions(listPresenceSessions(now.getTime()));
  const peaks = await getPresencePeaks(now);

  return {
    total: aggregate.total,
    users: aggregate.users.length,
    guests: aggregate.guests,
    playing: aggregate.playingUsers,
    animeCount: aggregate.activeAnimeIds.length,
    sessions: aggregate.sessions,
    generatedAt: now.toISOString(),
    ttlSeconds: Math.round(PRESENCE_TTL_MS / 1000),
    peak24h: peaks.peak24h,
    allTimePeak: peaks.allTimePeak,
  };
}

export async function getPresenceUserList(
  limit: number,
  now: Date = new Date()
): Promise<PresenceUserListData> {
  const aggregate = aggregatePresenceSessions(listPresenceSessions(now.getTime()));
  const selected = aggregate.users.slice(0, limit);

  const userIds = selected.map((user) => user.userId);
  const animeIds = selected.flatMap((user) =>
    user.playback ? [user.playback.animeId] : []
  );

  const [userBriefs, animeBriefs] = await Promise.all([
    findUsersByIDs(userIds),
    loadAnimeBriefs(animeIds),
  ]);

  const items: PresenceUserItem[] = selected.map((user) => {
    const brief = userBriefs.get(user.userId);
    let playback: PresencePlaybackInfo | null = null;

    if (user.playback) {
      const info = animeBriefs.get(user.playback.animeId);
      playback = {
        animeId: user.playback.animeId,
        title: info?.title?.trim() || info?.name || UNKNOWN_ANIME_TITLE,
        poster: info?.poster ?? null,
        episode: user.playback.episode,
        currentTime: user.playback.currentTime,
        duration: user.playback.duration,
        playing: user.playback.playing,
      };
    }

    return {
      userId: user.userId,
      name: brief?.name || `用户 #${user.userId}`,
      avatarUrl: brief?.avatarUrl ?? null,
      isAdmin: brief?.isAdmin ?? false,
      status: user.status,
      sessionCount: user.sessionCount,
      deviceCount: user.deviceCount,
      lastSeenAt: new Date(user.lastSeenAt).toISOString(),
      pageLabel: pageLabelForPath(user.page.path),
      playback,
    };
  });

  return {
    generatedAt: now.toISOString(),
    total: aggregate.users.length,
    items,
  };
}
