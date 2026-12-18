import { and, eq, inArray } from "drizzle-orm";
import {
  FOLLOW_FEED_TIMEZONE,
  type FollowFeedAnimeItem,
  type FollowFeedData,
  type FollowFeedWeekday,
} from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { follow } from "../../../common/database/schema/follow.js";
import { viewHistory } from "../../../common/database/schema/view-history.js";
import { transformBangumiImageUrl } from "../../../common/tools/bangumi-image.js";
import {
  buildAnimeGroupKey,
  buildAnimeIdentityKey,
} from "../../../common/tools/anime-identity.js";
import {
  beijingDateString,
  beijingDayRangeMs,
  toBeijingDateParts,
} from "../../../common/tools/beijing-time.js";
import { getBangumiImageSettings } from "../bangumi/image-settings.js";
import {
  getBangumiCalendar,
  type BangumiCalendarItem,
} from "../bangumi/calendar.js";
import { loadAnimeMetadata } from "./airing-schedule.js";
import {
  cleanAnimeTitle,
  computeSiteEpisodeSet,
  deriveMetadataSlot,
  parseSiteBgmid,
} from "./airing-schedule-core.js";
import {
  buildFollowFeedCounts,
  buildFollowFeedItem,
  createEmptyFollowCounts,
  sortFollowFeedItems,
  type FollowFeedHistoryRowInput,
} from "./follow-feed-core.js";
import { getSeasonEpisodeIndex } from "./site-season-index.js";

export interface GetFollowFeedOptions {
  userID?: number | null;
  now?: Date;
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function emptyFollowFeedData(
  authenticated: boolean,
  today: string,
  generatedAt: string
): FollowFeedData {
  return {
    authenticated,
    generatedAt,
    timezone: FOLLOW_FEED_TIMEZONE,
    today,
    counts: createEmptyFollowCounts(),
    items: [],
  };
}

/**
 * 首页「追番动态」聚合接口：
 * 只读取用户 status=1（在看）追番、站内 file_index 季度缓存、Bangumi 本地元数据与 6h 日历缓存；
 * 不执行任何数据库迁移，也不调用云盘 driver / 扫盘。
 */
export async function getFollowFeed(options: GetFollowFeedOptions = {}): Promise<FollowFeedData> {
  const now = options.now ?? new Date();
  const today = beijingDateString(now);
  const generatedAt = now.toISOString();
  const userID = options.userID ?? null;
  if (userID == null) {
    return emptyFollowFeedData(false, today, generatedAt);
  }

  const followRows = await db
    .select({ animeId: follow.anime_id })
    .from(follow)
    .where(and(eq(follow.user_id, userID), eq(follow.status, 1)));

  const followedIds = [...new Set(followRows.map((row) => row.animeId))];
  if (followedIds.length === 0) {
    return emptyFollowFeedData(true, today, generatedAt);
  }

  const animeRows = await db
    .select()
    .from(anime)
    .where(inArray(anime.id, followedIds))
    .orderBy(anime.id);

  const activeRows = animeRows.filter(
    (row) => row.deleted === 0 && followedIds.includes(row.id)
  );
  if (activeRows.length === 0) {
    return emptyFollowFeedData(true, today, generatedAt);
  }

  const activeIds = activeRows.map((row) => row.id);
  const bgmidSet = new Set<number>();
  for (const row of activeRows) {
    const bgmid = parseSiteBgmid(row.bgmid);
    if (bgmid != null) bgmidSet.add(bgmid);
  }

  // 按 年/分类 复用共享季度索引（file_index 60s 缓存，绝不触发扫盘）
  const seasonGroups = new Map<string, { year: string; type: string }>();
  for (const row of activeRows) {
    const key = buildAnimeGroupKey(row.year, row.type);
    if (!seasonGroups.has(key)) {
      seasonGroups.set(key, { year: row.year, type: row.type });
    }
  }
  const seasonKeys = [...seasonGroups.keys()];
  const seasonIndexPromises = seasonKeys.map((key) =>
    getSeasonEpisodeIndex(seasonGroups.get(key)!)
  );

  const historyPromise = db
    .select({
      id: viewHistory.id,
      animeID: viewHistory.animeID,
      fileName: viewHistory.fileName,
      episode: viewHistory.episode,
      currentTime: viewHistory.currentTime,
      totalTime: viewHistory.totalTime,
      watchMethod: viewHistory.watchMethod,
      lastReportTime: viewHistory.lastReportTime,
    })
    .from(viewHistory)
    .where(
      and(eq(viewHistory.userID, userID), inArray(viewHistory.animeID, activeIds))
    );

  const [metadataByBgmid, imageConfig, calendar, historyRows, ...seasonIndexes] =
    await Promise.all([
      loadAnimeMetadata([...bgmidSet]),
      getBangumiImageSettings(),
      getBangumiCalendar(),
      historyPromise,
      ...seasonIndexPromises,
    ]);

  const seasonIndexByKey = new Map(
    seasonKeys.map((key, index) => [key, seasonIndexes[index]!])
  );

  const historyByAnimeId = new Map<number, FollowFeedHistoryRowInput[]>();
  for (const row of historyRows) {
    const lastReportTime = row.lastReportTime
      ? row.lastReportTime.getTime()
      : null;
    let list = historyByAnimeId.get(row.animeID);
    if (!list) {
      list = [];
      historyByAnimeId.set(row.animeID, list);
    }
    list.push({
      id: row.id,
      fileName: row.fileName ?? null,
      episode: row.episode ?? null,
      currentTime: row.currentTime ?? null,
      totalTime: row.totalTime ?? null,
      watchMethod: row.watchMethod ?? null,
      lastReportTime,
    });
  }

  const calendarByBgmid = new Map<
    number,
    { weekday: FollowFeedWeekday; item: BangumiCalendarItem }
  >();
  if (calendar) {
    for (const group of calendar.weekdays) {
      for (const item of group.items) {
        if (!calendarByBgmid.has(item.id)) {
          calendarByBgmid.set(item.id, { weekday: group.weekday, item });
        }
      }
    }
  }

  const todayWeekday = toBeijingDateParts(now).weekday as FollowFeedWeekday;
  const { start: dayStartMs, end: dayEndMs } = beijingDayRangeMs(now);

  const items: FollowFeedAnimeItem[] = [];
  for (const row of activeRows) {
    const bgmid = parseSiteBgmid(row.bgmid);
    const metadata = bgmid != null ? metadataByBgmid.get(bgmid) ?? null : null;
    const subject = metadata?.subject ?? null;
    const calendarHit = bgmid != null ? calendarByBgmid.get(bgmid) ?? null : null;
    const calendarItem = calendarHit?.item ?? null;

    const metadataSlot = metadata
      ? deriveMetadataSlot({
          subjectDate: subject?.date ?? null,
          episodeAirdate: metadata.episodeAirdate,
          infobox: metadata.infobox,
        })
      : null;
    const airWeekday =
      (metadataSlot?.weekday as FollowFeedWeekday | null | undefined) ??
      calendarHit?.weekday ??
      null;
    const airTime = metadataSlot?.airTime ?? null;

    const poster = firstNonEmpty(
      transformBangumiImageUrl(row.poster, imageConfig, { appendSuffix: true }),
      transformBangumiImageUrl(subject?.image_large, imageConfig, { appendSuffix: true }),
      transformBangumiImageUrl(calendarItem?.images?.large, imageConfig, {
        appendSuffix: true,
      }),
      transformBangumiImageUrl(calendarItem?.images?.common, imageConfig, {
        appendSuffix: true,
      })
    );
    const title =
      firstNonEmpty(cleanAnimeTitle(row.title)) ??
      firstNonEmpty(row.title) ??
      firstNonEmpty(subject?.name_cn) ??
      firstNonEmpty(calendarItem?.name_cn) ??
      firstNonEmpty(calendarItem?.name) ??
      row.name;

    const seasonKey = buildAnimeGroupKey(row.year, row.type);
    const seasonIndex = seasonIndexByKey.get(seasonKey);
    const files =
      seasonIndex?.filesByAnimeKey.get(
        buildAnimeIdentityKey(row.year, row.type, row.name)
      ) ?? [];
    const episodeSet = computeSiteEpisodeSet(files, {
      episodeStart: row.episode_start ?? null,
      eps: subject?.eps ?? null,
    });

    items.push(
      buildFollowFeedItem({
        animeId: row.id,
        title,
        poster,
        year: row.year,
        type: row.type,
        bgmid,
        episodes: episodeSet.episodes,
        history: historyByAnimeId.get(row.id) ?? [],
        episodeStart: row.episode_start ?? null,
        eps: subject?.eps ?? null,
        airWeekday,
        airTime,
        todayWeekday,
        dayStartMs,
        dayEndMs,
      })
    );
  }

  const sortedItems = sortFollowFeedItems(items);
  return {
    authenticated: true,
    generatedAt,
    timezone: FOLLOW_FEED_TIMEZONE,
    today,
    counts: buildFollowFeedCounts(sortedItems),
    items: sortedItems,
  };
}