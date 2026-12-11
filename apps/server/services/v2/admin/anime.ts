import { and, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { computeEpisodeStart } from "../bangumi/episode-start.js";
import { recordAdminAudit } from "./audit.js";
import {
  AnimeIdentityValidationError,
  buildAnimeIdentityKey,
  deriveAnimeFieldsFromName,
  isAnimeSentinelBgmid,
  normalizeAnimeBgmid,
  normalizeAnimeOptionalText,
  validateAnimeText,
  validateAnimeYear,
} from "../../../common/tools/anime-identity.js";

export { AnimeIdentityValidationError };

export class AnimeConflictError extends Error {}

export interface ListAnimeAdminOptions {
  page: number;
  pageSize: number;
  search?: string;
  deleted?: number;
}

export interface AnimeListItem {
  id: number;
  year: string;
  type: string;
  name: string;
  views: number;
  bgmid: string | null;
  nsfw: number;
  title: string | null;
  deleted: number;
  poster: string | null;
  episode_start: number | null;
  episode_start_manual: 0 | 1;
}

/** 管理员可编辑的字段白名单 (排除 id / episode_start* 等受控字段) */
export type AnimeUpdatePatch = Partial<
  Pick<
    typeof anime.$inferSelect,
    "year" | "type" | "name" | "bgmid" | "nsfw" | "title" | "deleted" | "poster" | "views"
  >
>;

export interface AnimeAdminRow {
  id: number;
  year: string;
  type: string;
  name: string;
  views: number;
  bgmid: string | null;
  nsfw: number;
  title: string | null;
  deleted: number;
  poster: string | null;
  episode_start: number | null;
  episode_start_manual: 0 | 1;
}

export interface CreateAnimeInput {
  year: string;
  type: string;
  name: string;
  bgmid?: string | null;
  title?: string | null;
  nsfw?: 0 | 1;
  poster?: string | null;
  episode_start?: number | null;
}

export interface CreateAnimeResult {
  created: boolean;
  row: AnimeAdminRow;
}

export interface BatchRestoreResult {
  restored: AnimeAdminRow[];
  missing: number[];
  unchanged: number[];
}

function toAnimeAdminRow(row: typeof anime.$inferSelect): AnimeAdminRow {
  return {
    id: row.id,
    year: row.year,
    type: row.type,
    name: row.name,
    views: row.views,
    bgmid: row.bgmid,
    nsfw: row.nsfw,
    title: row.title,
    deleted: row.deleted,
    poster: row.poster,
    episode_start: row.episode_start,
    episode_start_manual: row.episode_start_manual === 1 ? 1 : 0,
  };
}

function assertEpisodeStart(value: number | null | undefined): void {
  if (value === null || value === undefined) return;
  if (!Number.isInteger(value) || value < 1) {
    throw new AnimeIdentityValidationError("episode_start 必须是 >= 1 的整数");
  }
}

function assertNameBgmidConsistent(name: string, bgmid: string | null): void {
  if (!bgmid || isAnimeSentinelBgmid(bgmid)) return;
  const derived = deriveAnimeFieldsFromName(name);
  if (derived.bgmid && derived.bgmid !== bgmid) {
    throw new AnimeIdentityValidationError(
      `name 末尾的 bgmid (${derived.bgmid}) 与 bgmid 字段 (${bgmid}) 不一致`,
    );
  }
}

/**
 * 管理员覆盖某 anime 的 episode_start。
 *
 * @param manual true = 手动覆盖 (写入 episode_start 并置 manual=1, sync 永不改写)
 *               false = 恢复自动 (置 manual=0 并立即重算回填)
 * @param episodeStart 仅当 manual=true 时需要, 必须为正整数
 * @returns 更新后的 episode_start 值 (null 表示 auto 且算出 <= 1)
 * @throws Error("番剧不存在") 当 laID 找不到对应行
 */
export async function setAnimeEpisodeStart(
  laID: number,
  manual: boolean,
  episodeStart?: number | null,
  operatorID?: number,
): Promise<number | null> {
  const [row] = await db
    .select({ bgmid: anime.bgmid })
    .from(anime)
    .where(eq(anime.id, laID))
    .limit(1);
  if (!row) throw new Error("番剧不存在");

  const before = await getAnimeAdmin(laID);

  if (manual) {
    if (typeof episodeStart !== "number" || !Number.isInteger(episodeStart) || episodeStart < 1) {
      throw new Error("手动覆盖必须提供 >= 1 的整数");
    }
    await db
      .update(anime)
      .set({ episode_start: episodeStart, episode_start_manual: 1 })
      .where(eq(anime.id, laID));
    if (operatorID !== undefined) {
      await recordAdminAudit({
        operatorID,
        action: "episode_start",
        targetID: laID,
        before: before
          ? {
              episode_start: before.episode_start,
              episode_start_manual: before.episode_start_manual,
            }
          : null,
        after: { episode_start: episodeStart, episode_start_manual: 1 },
      });
    }
    return episodeStart;
  }

  // 恢复 auto: 先重算 (只读, 不依赖任何写入), 再用单条 UPDATE 同时置 manual=0 与回填值,
  // 避免分两步写时中途抛错导致 manual=0 但 episode_start 仍为旧覆盖值的脏状态。
  const bgmidNum = row.bgmid != null ? parseInt(String(row.bgmid), 10) : NaN;
  const start =
    Number.isFinite(bgmidNum) && bgmidNum > 0
      ? await computeEpisodeStart(bgmidNum)
      : null;
  await db
    .update(anime)
    .set({ episode_start_manual: 0, episode_start: start })
    .where(eq(anime.id, laID));
  if (operatorID !== undefined) {
    await recordAdminAudit({
      operatorID,
      action: "episode_start",
      targetID: laID,
      before: before
        ? {
            episode_start: before.episode_start,
            episode_start_manual: before.episode_start_manual,
          }
        : null,
      after: { episode_start: start, episode_start_manual: 0 },
    });
  }
  return start;
}

export interface AnimeEpisodeStartAdmin {
  id: number;
  name: string;
  bgmid: string | null;
  episode_start: number | null;
  /** 0 = auto, 1 = manual */
  episode_start_manual: 0 | 1;
}

/**
 * 查询单个 anime 的 episode_start 元信息。
 * 不存在时返回 null。
 */
export async function getAnimeEpisodeStartAdmin(
  laID: number
): Promise<AnimeEpisodeStartAdmin | null> {
  const [row] = await db
    .select({
      id: anime.id,
      name: anime.name,
      bgmid: anime.bgmid,
      episode_start: anime.episode_start,
      episode_start_manual: anime.episode_start_manual,
    })
    .from(anime)
    .where(eq(anime.id, laID))
    .limit(1);
  if (!row) return null;
    return {
      ...row,
      episode_start_manual: row.episode_start_manual === 1 ? 1 : 0,
    };
}

/**
 * 查询单个 anime 的全部可编辑字段, 供后台表单回填。
 * 不存在时返回 null。
 */
export async function getAnimeAdmin(
  laID: number
): Promise<AnimeAdminRow | null> {
  const [row] = await db.select().from(anime).where(eq(anime.id, laID)).limit(1);
  if (!row) return null;
  return toAnimeAdminRow(row);
}

/**
 * 分页列表, 供后台浏览定位。search 为纯数字时按 laID 精确 + bgmid 模糊;
 * 否则按 name / title 模糊匹配。deleted 不传则含全部。
 */
export async function listAnimeAdmin(
  options: ListAnimeAdminOptions
): Promise<{ list: AnimeListItem[]; total: number }> {
  const { page, pageSize, search, deleted } = options;
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (deleted === 0 || deleted === 1) {
    conditions.push(eq(anime.deleted, deleted));
  }
  if (search) {
    const escaped = search.replace(/%/g, "\\%").replace(/_/g, "\\_");
    if (/^\d+$/.test(search)) {
      const num = Number(search);
      conditions.push(
        or(eq(anime.id, num), like(anime.bgmid, `%${escaped}%`), like(anime.name, `%${escaped}%`))
      );
    } else {
      conditions.push(or(like(anime.name, `%${escaped}%`), like(anime.title, `%${escaped}%`), like(anime.bgmid, `%${escaped}%`)));
    }
  }

  const where = conditions.length ? and(...conditions) : undefined;

  const [rows, countResult] = await Promise.all([
    db
      .select()
      .from(anime)
      .where(where)
      .orderBy(desc(anime.id))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ count: sql<number>`COUNT(*)` })
      .from(anime)
      .where(where)
      .then((r) => Number(r[0].count)),
  ]);

  return { list: rows.map(toAnimeAdminRow), total: countResult };
}

/**
 * 按 laID 批量查询后台列表字段; 用于番剧选择器回填标题。
 * 返回顺序与请求 ids 一致, 不存在的 ID 会被跳过。
 */
export async function getAnimeAdminByIds(ids: number[]): Promise<AnimeListItem[]> {
  if (ids.length === 0) return [];
  const rows = await db.select().from(anime).where(inArray(anime.id, ids));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toAnimeAdminRow(row)] : [];
  });
}

/**
 * 幂等创建番剧。
 *
 * - 同 identity key (year/type/name, 年份 2026 与 2026年 等价) 已存在时返回既有行, created=false；
 * - 同 bgmid 已存在于不同 key 时抛 AnimeConflictError；
 * - 不加数据库唯一索引: 生产历史数据可能已有重复 year+type+name, 由事务内应用层查重兜底。
 */
export async function createAnime(
  input: CreateAnimeInput,
  operatorID?: number,
): Promise<CreateAnimeResult> {
  const year = validateAnimeYear(input.year);
  const type = validateAnimeText(input.type, "type");
  const name = validateAnimeText(input.name, "name");
  const derived = deriveAnimeFieldsFromName(name);

  let bgmid = normalizeAnimeBgmid(input.bgmid);
  if (bgmid === null || bgmid === undefined) bgmid = derived.bgmid;
  assertNameBgmidConsistent(name, bgmid);

  const titleInput = normalizeAnimeOptionalText(input.title);
  const title = titleInput || derived.title || null;
  const poster = normalizeAnimeOptionalText(input.poster) ?? null;
  const nsfw = input.nsfw ?? derived.nsfw;
  assertEpisodeStart(input.episode_start);

  const key = buildAnimeIdentityKey(year, type, name);

  const created = await db.transaction(async (tx) => {
    const rows = await tx.select().from(anime);

    const existing = rows
      .filter((row) => buildAnimeIdentityKey(row.year, row.type, row.name) === key)
      .sort((a, b) => a.deleted - b.deleted)[0];
    if (existing) return { created: false, row: existing };

    if (bgmid && !isAnimeSentinelBgmid(bgmid)) {
      const conflict = rows.find(
        (row) =>
          row.bgmid === bgmid &&
          buildAnimeIdentityKey(row.year, row.type, row.name) !== key,
      );
      if (conflict) {
        throw new AnimeConflictError(
          `Bangumi ID ${bgmid} 已存在于 ${conflict.year}/${conflict.type}/${conflict.name} (laID ${conflict.id})，疑似重复或改名`,
        );
      }
    }

    const [result] = await tx.insert(anime).values({
      year,
      type,
      name,
      bgmid,
      title,
      nsfw,
      poster,
      deleted: 0,
      episode_start: input.episode_start ?? null,
      episode_start_manual: input.episode_start == null ? 0 : 1,
    });
    const id = Number(result.insertId);
    const [row] = await tx
      .select()
      .from(anime)
      .where(eq(anime.id, id))
      .limit(1);
    if (!row) throw new Error("创建番剧后未能读取数据");
    return { created: true, row };
  });

  const row = toAnimeAdminRow(created.row);
  if (created.created && operatorID !== undefined) {
    await recordAdminAudit({
      operatorID,
      action: "create",
      targetID: row.id,
      before: null,
      after: row,
    });
  }
  return { created: created.created, row };
}

/**
 * 管理员更新 anime 的基本字段 (PATCH 语义: 仅写入传入字段)。
 *
 * 保留 deleted 字段以兼容既有调用；后台行内删除/恢复走 setAnimeDeleted。
 */
export async function updateAnime(
  laID: number,
  patch: AnimeUpdatePatch,
  operatorID?: number,
): Promise<AnimeAdminRow> {
  const existing = await getAnimeAdmin(laID);
  if (!existing) throw new Error("番剧不存在");

  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) updates[key] = value;
  }

  if (updates.year !== undefined) {
    updates.year = validateAnimeYear(String(updates.year));
  }
  if (updates.type !== undefined) {
    updates.type = validateAnimeText(String(updates.type), "type");
  }
  if (updates.name !== undefined) {
    updates.name = validateAnimeText(String(updates.name), "name");
  }

  const mergedYear = (updates.year as string | undefined) ?? existing.year;
  const mergedType = (updates.type as string | undefined) ?? existing.type;
  const mergedName = (updates.name as string | undefined) ?? existing.name;
  const mergedBgmid =
    updates.bgmid === undefined
      ? existing.bgmid
      : normalizeAnimeBgmid(updates.bgmid as string | null) ?? null;

  if (updates.bgmid !== undefined) updates.bgmid = mergedBgmid;
  if (updates.title !== undefined) {
    updates.title = normalizeAnimeOptionalText(updates.title as string | null) ?? null;
  }
  if (updates.poster !== undefined) {
    updates.poster = normalizeAnimeOptionalText(updates.poster as string | null) ?? null;
  }
  if (updates.name !== undefined || updates.bgmid !== undefined) {
    assertNameBgmidConsistent(mergedName, mergedBgmid);
  }

  const identityChanged =
    updates.year !== undefined ||
    updates.type !== undefined ||
    updates.name !== undefined;
  if (identityChanged) {
    const key = buildAnimeIdentityKey(mergedYear, mergedType, mergedName);
    const rows = await db.select().from(anime);
    const conflict = rows.find(
      (row) =>
        row.id !== laID &&
        buildAnimeIdentityKey(row.year, row.type, row.name) === key,
    );
    if (conflict) {
      throw new AnimeConflictError(
        `已存在相同 year/type/name 的番剧 (laID ${conflict.id})`,
      );
    }
  }

  if (Object.keys(updates).length > 0) {
    await db.update(anime).set(updates).where(eq(anime.id, laID));
  }

  const refreshed = await getAnimeAdmin(laID);
  if (!refreshed) throw new Error("番剧不存在");
  if (operatorID !== undefined) {
    await recordAdminAudit({
      operatorID,
      action: "update",
      targetID: laID,
      before: existing,
      after: refreshed,
    });
  }
  return refreshed;
}

/**
 * 软删除/恢复单条番剧。已处于目标状态时幂等返回, 不重复写审计。
 */
export async function setAnimeDeleted(
  laID: number,
  deleted: 0 | 1,
  operatorID?: number,
): Promise<AnimeAdminRow> {
  const existing = await getAnimeAdmin(laID);
  if (!existing) throw new Error("番剧不存在");
  if (existing.deleted === deleted) return existing;

  await db.update(anime).set({ deleted }).where(eq(anime.id, laID));
  const refreshed = await getAnimeAdmin(laID);
  if (!refreshed) throw new Error("番剧不存在");
  if (operatorID !== undefined) {
    await recordAdminAudit({
      operatorID,
      action: deleted === 1 ? "delete" : "restore",
      targetID: laID,
      before: existing,
      after: refreshed,
    });
  }
  return refreshed;
}

/**
 * 批量恢复回收站条目。仅更新当前 deleted=1 的行；不存在的 ID 与已恢复的 ID 分别返回。
 */
export async function restoreAnimeBatch(
  laIDs: number[],
  operatorID?: number,
): Promise<BatchRestoreResult> {
  const ids = [...new Set(laIDs)];
  if (ids.length === 0) return { restored: [], missing: [], unchanged: [] };

  const rows = await db.select().from(anime).where(inArray(anime.id, ids));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const missing = ids.filter((id) => !byId.has(id));
  const unchanged = ids.filter((id) => byId.get(id)?.deleted === 0);
  const restorable = ids.filter((id) => byId.get(id)?.deleted === 1);
  if (restorable.length === 0) return { restored: [], missing, unchanged };

  await db
    .update(anime)
    .set({ deleted: 0 })
    .where(and(inArray(anime.id, restorable), eq(anime.deleted, 1)));

  const refreshedRows = await db
    .select()
    .from(anime)
    .where(inArray(anime.id, restorable));
  const refreshedById = new Map(refreshedRows.map((row) => [row.id, row]));
  const restored = restorable
    .map((id) => refreshedById.get(id))
    .filter((row): row is typeof anime.$inferSelect => !!row);

  if (operatorID !== undefined) {
    for (const row of restored) {
      await recordAdminAudit({
        operatorID,
        action: "batch_restore",
        targetID: row.id,
        before: byId.get(row.id),
        after: row,
      });
    }
  }

  return {
    restored: restored.map(toAnimeAdminRow),
    missing,
    unchanged,
  };
}
