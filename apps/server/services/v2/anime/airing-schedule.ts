import { and, asc, desc, eq, inArray, like, or } from "drizzle-orm";
import type { AiringScheduleData, AiringScheduleItem } from "@lavaanime/shared";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { drives } from "../../../common/database/schema/drive.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { follow } from "../../../common/database/schema/follow.js";
import { subjects } from "../../../common/database/schema/bangumi-subjects.js";
import { subjectEpisodes } from "../../../common/database/schema/bangumi-episodes.js";
import { subjectInfobox } from "../../../common/database/schema/bangumi-subject-infobox.js";
import { transformBangumiImageUrl } from "../../../common/tools/bangumi-image.js";
import {
  ANIME_YEAR_PATTERN,
  buildAnimeIdentityKey,
  normalizeAnimeYear,
} from "../../../common/tools/anime-identity.js";
import {
  beijingDateString,
  beijingDayRangeMs,
  currentBeijingSeason,
  seasonMonthOfType,
  type IsoWeekday,
} from "../../../common/tools/beijing-time.js";
import { log } from "../../../common/tools/logger.js";
import { getBangumiImageSettings } from "../bangumi/image-settings.js";
import {
  getBangumiCalendar,
  type BangumiCalendarItem,
} from "../bangumi/calendar.js";
import {
  buildBangumiUrl,
  buildScheduleDays,
  cleanAnimeTitle,
  computeSiteEpisodeStats,
  deriveMetadataSlot,
  hasUpdateInRange,
  parseSiteBgmid,
  type RawEpisodeFile,
  type SiteEpisodeStats,
} from "./airing-schedule-core.js";

export type AiringScheduleScope = "site" | "all";

export interface GetAiringScheduleOptions {
  scope: AiringScheduleScope;
  userID?: number | null;
  now?: Date;
}

type AnimeRow = typeof anime.$inferSelect;
type SubjectRow = typeof subjects.$inferSelect;

interface AnimeMetadata {
  subject: SubjectRow | null;
  episodeAirdate: string | null;
  infobox: Record<string, string>;
}

interface LocalSiteAnime {
  row: AnimeRow;
  bgmid: number | null;
  title: string;
  stats: SiteEpisodeStats;
  metadata: AnimeMetadata | null;
}

interface LocalBase {
  seasonKey: string;
  items: LocalSiteAnime[];
}

const LOCAL_CACHE_TTL_MS = 60_000;
const MAX_SEASON_FILES = 20_000;
const INFOBOX_KEYS = ["放送时间", "放送时刻", "放送星期", "放送开始"];

let cachedLocal: { seasonKey: string; expiresAt: number; data: LocalBase } | null = null;
let localInflight: { seasonKey: string; promise: Promise<LocalBase> } | null = null;
let localGeneration = 0;

export function invalidateAiringScheduleCache(): void {
  localGeneration++;
  cachedLocal = null;
  localInflight = null;
}

function parseRatingScore(value: unknown): number | null {
  if (value == null) return null;
  const numeric = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isFinite(numeric) ? numeric : null;
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

async function loadMetadata(bgmids: number[]): Promise<Map<number, AnimeMetadata>> {
  const result = new Map<number, AnimeMetadata>();
  if (bgmids.length === 0) return result;

  const subjectRows = await db.select().from(subjects).where(inArray(subjects.bgmid, bgmids));
  if (subjectRows.length === 0) return result;

  const subjectByBgmid = new Map(subjectRows.map((row) => [row.bgmid, row]));
  const subjectIds = subjectRows.map((row) => row.id);

  const episodeRows = await db
    .select({
      subjectId: subjectEpisodes.subject_id,
      airdate: subjectEpisodes.airdate,
    })
    .from(subjectEpisodes)
    .where(and(inArray(subjectEpisodes.subject_id, subjectIds), eq(subjectEpisodes.type, 0)))
    .orderBy(asc(subjectEpisodes.subject_id), asc(subjectEpisodes.sort));

  const airdateBySubjectId = new Map<number, string>();
  for (const row of episodeRows) {
    if (airdateBySubjectId.has(row.subjectId)) continue;
    const airdate = row.airdate?.trim() ?? "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(airdate)) {
      airdateBySubjectId.set(row.subjectId, airdate);
    }
  }

  const infoboxRows = await db
    .select({
      subjectId: subjectInfobox.subject_id,
      key: subjectInfobox.key,
      value: subjectInfobox.value,
    })
    .from(subjectInfobox)
    .where(
      and(
        inArray(subjectInfobox.subject_id, subjectIds),
        inArray(subjectInfobox.key, INFOBOX_KEYS)
      )
    );

  const infoboxBySubjectId = new Map<number, Record<string, string>>();
  for (const row of infoboxRows) {
    let map = infoboxBySubjectId.get(row.subjectId);
    if (!map) {
      map = {};
      infoboxBySubjectId.set(row.subjectId, map);
    }
    if (map[row.key] === undefined && typeof row.value === "string") {
      map[row.key] = row.value;
    }
  }

  for (const bgmid of bgmids) {
    const subject = subjectByBgmid.get(bgmid) ?? null;
    result.set(bgmid, {
      subject,
      episodeAirdate: subject ? airdateBySubjectId.get(subject.id) ?? null : null,
      infobox: subject ? infoboxBySubjectId.get(subject.id) ?? {} : {},
    });
  }
  return result;
}

async function buildLocalBase(
  season: { year: string; type: string },
  seasonKey: string
): Promise<LocalBase> {
  const targetYear = normalizeAnimeYear(season.year);
  const targetMonth = seasonMonthOfType(season.type);

  const allAnime = await db
    .select()
    .from(anime)
    .where(eq(anime.deleted, 0))
    .orderBy(asc(anime.id));

  const seasonRows: AnimeRow[] = [];
  const seenBgmid = new Map<number, number>();
  for (const row of allAnime) {
    if (normalizeAnimeYear(row.year) !== targetYear) continue;
    const matchesType =
      row.type.trim() === season.type.trim() ||
      (targetMonth != null && seasonMonthOfType(row.type) === targetMonth);
    if (!matchesType) continue;

    const bgmid = parseSiteBgmid(row.bgmid);
    if (bgmid != null) {
      const existingId = seenBgmid.get(bgmid);
      if (existingId != null) {
        log.warn(
          `[airing-schedule] 当季存在重复 bgmid=${bgmid} 的番剧（${existingId} 与 ${row.id}），保留较小 id`
        );
        continue;
      }
      seenBgmid.set(bgmid, row.id);
    }
    seasonRows.push(row);
  }

  if (seasonRows.length === 0) {
    return { seasonKey, items: [] };
  }

  const metadataByBgmid = await loadMetadata([...seenBgmid.keys()]);

  const yearForms = new Set<string>([season.year.trim(), targetYear]);
  const pathConditions = [...yearForms].map((year) =>
    like(fileIndex.path, `/${year}/${season.type.trim()}/%`)
  );

  const fileRows = await db
    .select({
      path: fileIndex.path,
      name: fileIndex.name,
      firstSeenAt: fileIndex.firstSeenAt,
    })
    .from(fileIndex)
    .innerJoin(
      drives,
      and(
        eq(drives.id, fileIndex.driveId),
        eq(drives.enabled, 1),
        eq(drives.librarySync, 1)
      )
    )
    .where(
      and(
        eq(fileIndex.deleted, 0),
        eq(fileIndex.type, "file"),
        pathConditions.length === 1 ? pathConditions[0] : or(...pathConditions)
      )
    )
    .orderBy(desc(fileIndex.firstSeenAt), desc(fileIndex.id))
    .limit(MAX_SEASON_FILES);

  if (fileRows.length >= MAX_SEASON_FILES) {
    log.warn(`[airing-schedule] 当季文件索引超过上限 ${MAX_SEASON_FILES}，结果可能被截断`);
  }

  const rowByKey = new Map<string, AnimeRow>();
  for (const row of seasonRows) {
    rowByKey.set(buildAnimeIdentityKey(row.year, row.type, row.name), row);
  }

  const filesByAnimeId = new Map<number, RawEpisodeFile[]>();
  for (const file of fileRows) {
    const segments = file.path.split("/").filter((segment) => segment.length > 0);
    if (segments.length < 4) continue;
    const [year, type, name] = segments;
    if (!ANIME_YEAR_PATTERN.test(year)) continue;
    const animeRow = rowByKey.get(buildAnimeIdentityKey(year, type, name));
    if (!animeRow) continue;

    let files = filesByAnimeId.get(animeRow.id);
    if (!files) {
      files = [];
      filesByAnimeId.set(animeRow.id, files);
    }
    files.push({
      relativePath: segments.slice(3).join("/"),
      name: file.name,
      firstSeenAt: file.firstSeenAt ? file.firstSeenAt.getTime() : null,
    });
  }

  const items: LocalSiteAnime[] = [];
  for (const row of seasonRows) {
    const bgmid = parseSiteBgmid(row.bgmid);
    const metadata = bgmid != null ? metadataByBgmid.get(bgmid) ?? null : null;
    const stats = computeSiteEpisodeStats(filesByAnimeId.get(row.id) ?? [], {
      episodeStart: row.episode_start ?? null,
      eps: metadata?.subject?.eps ?? null,
    });
    items.push({
      row,
      bgmid,
      title: cleanAnimeTitle(row.title) || row.name,
      stats,
      metadata,
    });
  }

  return { seasonKey, items };
}

async function getLocalBase(season: { year: string; type: string }): Promise<LocalBase> {
  const seasonKey = `${normalizeAnimeYear(season.year)}/${season.type}`;
  if (
    cachedLocal &&
    cachedLocal.seasonKey === seasonKey &&
    Date.now() < cachedLocal.expiresAt
  ) {
    return cachedLocal.data;
  }
  if (localInflight && localInflight.seasonKey === seasonKey) {
    return localInflight.promise;
  }

  const generation = localGeneration;
  const promise = buildLocalBase(season, seasonKey).then((data) => {
    if (generation === localGeneration) {
      cachedLocal = { seasonKey, expiresAt: Date.now() + LOCAL_CACHE_TTL_MS, data };
    }
    return data;
  });
  localInflight = { seasonKey, promise };
  const clear = () => {
    if (localInflight && localInflight.promise === promise) localInflight = null;
  };
  promise.then(clear, clear);
  return promise;
}

export async function getAiringSchedule(
  options: GetAiringScheduleOptions
): Promise<AiringScheduleData> {
  const now = options.now ?? new Date();
  const scope = options.scope;
  const today = beijingDateString(now);
  const season = currentBeijingSeason(now);
  const { start: dayStart, end: dayEnd } = beijingDayRangeMs(now);

  const [imageConfig, calendar, localBase] = await Promise.all([
    getBangumiImageSettings(),
    getBangumiCalendar(),
    getLocalBase(season),
  ]);

  const source: AiringScheduleData["source"] = calendar ? calendar.source : "local";
  const stale = calendar ? calendar.stale : true;

  const calendarByBgmid = new Map<
    number,
    { weekday: IsoWeekday; item: BangumiCalendarItem }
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

  const items: AiringScheduleItem[] = [];
  const siteBgmidSet = new Set<number>();

  for (const entry of localBase.items) {
    const bgmid = entry.bgmid;
    if (bgmid != null) siteBgmidSet.add(bgmid);
    const calendarHit = bgmid != null ? calendarByBgmid.get(bgmid) ?? null : null;
    const meta = entry.metadata;
    const subject = meta?.subject ?? null;
    const calendarItem = calendarHit?.item ?? null;

    const metadataSlot = meta
      ? deriveMetadataSlot({
          subjectDate: subject?.date ?? null,
          episodeAirdate: meta.episodeAirdate,
          infobox: meta.infobox,
        })
      : null;

    let weekday: IsoWeekday | null = metadataSlot?.weekday ?? null;
    const airDate = metadataSlot?.airDate ?? null;
    const airTime = metadataSlot?.airTime ?? null;
    if (weekday == null && calendarHit) weekday = calendarHit.weekday;

    const poster = firstNonEmpty(
      transformBangumiImageUrl(entry.row.poster, imageConfig, { appendSuffix: true }),
      transformBangumiImageUrl(subject?.image_large, imageConfig, { appendSuffix: true }),
      transformBangumiImageUrl(calendarItem?.images?.large, imageConfig, {
        appendSuffix: true,
      }),
      transformBangumiImageUrl(calendarItem?.images?.common, imageConfig, {
        appendSuffix: true,
      })
    );

    const name =
      firstNonEmpty(subject?.name_cn) ??
      firstNonEmpty(entry.title) ??
      firstNonEmpty(calendarItem?.name_cn) ??
      firstNonEmpty(calendarItem?.name) ??
      entry.row.name;
    const originalName = firstNonEmpty(subject?.name, calendarItem?.name);

    items.push({
      bgmid,
      animeId: entry.row.id,
      inSite: true,
      name,
      originalName,
      poster,
      ratingScore: parseRatingScore(subject?.rating_score) ?? calendarItem?.ratingScore ?? null,
      ratingRank: subject?.rating_rank ?? calendarItem?.ratingRank ?? null,
      weekday,
      airDate,
      airTime,
      latestEpisode: entry.stats.latestEpisode,
      latestUpdatedAt:
        entry.stats.latestUpdatedAt != null
          ? new Date(entry.stats.latestUpdatedAt).toISOString()
          : null,
      updatedToday: hasUpdateInRange(entry.stats.fileTimes, dayStart, dayEnd),
      isFollowed: false,
      followStatus: null,
      bangumiUrl: buildBangumiUrl(bgmid),
    });
  }

  if (scope === "all" && calendar) {
    for (const [bgmid, hit] of calendarByBgmid.entries()) {
      if (siteBgmidSet.has(bgmid)) continue;
      const item = hit.item;
      const poster = firstNonEmpty(
        transformBangumiImageUrl(item.images?.large, imageConfig, { appendSuffix: true }),
        transformBangumiImageUrl(item.images?.common, imageConfig, { appendSuffix: true }),
        transformBangumiImageUrl(item.images?.medium, imageConfig, { appendSuffix: true }),
        transformBangumiImageUrl(item.images?.small, imageConfig, { appendSuffix: true }),
        transformBangumiImageUrl(item.images?.grid, imageConfig, { appendSuffix: true })
      );
      items.push({
        bgmid,
        animeId: null,
        inSite: false,
        name: firstNonEmpty(item.name_cn) ?? firstNonEmpty(item.name) ?? String(bgmid),
        originalName: firstNonEmpty(item.name),
        poster,
        ratingScore: item.ratingScore,
        ratingRank: item.ratingRank,
        weekday: hit.weekday,
        airDate: null,
        airTime: null,
        latestEpisode: null,
        latestUpdatedAt: null,
        updatedToday: false,
        isFollowed: false,
        followStatus: null,
        bangumiUrl: buildBangumiUrl(bgmid),
      });
    }
  }

  if (options.userID != null) {
    const animeIds = [
      ...new Set(
        items
          .filter((item) => item.inSite && item.animeId != null)
          .map((item) => item.animeId as number)
      ),
    ];
    if (animeIds.length > 0) {
      const followRows = await db
        .select({ animeId: follow.anime_id, status: follow.status })
        .from(follow)
        .where(
          and(eq(follow.user_id, options.userID), inArray(follow.anime_id, animeIds))
        );
      const statusByAnimeId = new Map<number, 0 | 1 | 2>();
      for (const row of followRows) {
        if (row.status === 0 || row.status === 1 || row.status === 2) {
          statusByAnimeId.set(row.animeId, row.status);
        }
      }
      for (const item of items) {
        if (!item.inSite || item.animeId == null) continue;
        const status = statusByAnimeId.get(item.animeId);
        if (status !== undefined) {
          item.followStatus = status;
          item.isFollowed = true;
        }
      }
    }
  }

  const { days, unscheduled } = buildScheduleDays(items, today);

  return {
    generatedAt: now.toISOString(),
    timezone: "Asia/Shanghai",
    today,
    season: { year: season.year, type: season.type },
    stale,
    source,
    days,
    unscheduled,
  };
}
