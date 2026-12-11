import { and, asc, count, desc, eq, gte, inArray, like, lt, notLike, or, sql } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { withDeadlockRetry } from "../../../common/database/retry.js";

const TTL_HOURS = 1;
const UPSERT_BATCH_SIZE = 500;

export interface FileIndexRecord {
  id: number;
  driveId: string;
  animeId: number | null;
  path: string;
  name: string;
  size: number;
  type: string;
  deleted: number;
  modified: Date | null;
  firstSeenAt: Date | null;
  indexedAt: Date;
}

export interface FileIndexUpsert {
  driveId: string;
  animeId?: number | null;
  path: string;
  name: string;
  size?: number;
  type: string;
  modified?: Date | null;
}

export interface UpsertEntriesOptions {
  /**
   * 是否在“新插入”时记录 first_seen_at。
   * 节点第一次全量导入时传 false，避免把整库老文件当成最近更新；
   * 日常扫描、按需刷新、软删除恢复都使用默认 true。
   */
  recordFirstSeen?: boolean;
}

function mapRow(row: typeof fileIndex.$inferSelect): FileIndexRecord {
  return { ...row };
}

/** 某个节点当前索引了多少行（含软删除），用于判断是否属于首次导入。 */
export async function countByDrive(driveId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(fileIndex)
    .where(eq(fileIndex.driveId, driveId));
  return Number(row?.value ?? 0);
}

function dirPrefix(dirPath: string): string {
  const normalized = dirPath.replace(/\/+$/, "");
  return normalized ? `${normalized}/` : "/";
}

export async function getByPath(
  driveId: string,
  dirPath: string
): Promise<FileIndexRecord[]> {
  return findActiveByDrive(driveId, dirPath);
}

export async function isCacheValid(driveId: string, dirPath: string): Promise<boolean> {
  const rows = await db
    .select({ indexedAt: fileIndex.indexedAt })
    .from(fileIndex)
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        like(fileIndex.path, `${dirPrefix(dirPath)}%`),
        eq(fileIndex.deleted, 0),
      ),
    )
    .orderBy(asc(fileIndex.indexedAt))
    .limit(1);

  if (rows.length === 0) return false;

  const ttlThreshold = new Date(Date.now() - TTL_HOURS * 60 * 60 * 1000);
  return rows[0].indexedAt > ttlThreshold;
}

export async function findActiveByDrive(
  driveId: string,
  dirPath: string
): Promise<FileIndexRecord[]> {
  return db
    .select()
    .from(fileIndex)
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        like(fileIndex.path, `${dirPrefix(dirPath)}%`),
        eq(fileIndex.deleted, 0),
      ),
    )
    .orderBy(asc(fileIndex.type), asc(fileIndex.name))
    .then((rows) => rows.map(mapRow));
}

export async function upsertEntries(
  entries: FileIndexUpsert[],
  options: UpsertEntriesOptions = {}
): Promise<FileIndexUpsert[]> {
  const recordFirstSeen = options.recordFirstSeen !== false;
  const firstSeenAt = recordFirstSeen ? new Date() : null;
  const changed: FileIndexUpsert[] = [];

  for (let offset = 0; offset < entries.length; offset += UPSERT_BATCH_SIZE) {
    const batch = entries.slice(offset, offset + UPSERT_BATCH_SIZE);
    const existingRows = await db
      .select({
        path: fileIndex.path,
        size: fileIndex.size,
        modified: fileIndex.modified,
        deleted: fileIndex.deleted,
      })
      .from(fileIndex)
      .where(
        and(
          eq(fileIndex.driveId, batch[0].driveId),
          inArray(
            fileIndex.path,
            batch.map((entry) => entry.path),
          ),
        ),
      );
    const existing = new Map(existingRows.map((row) => [row.path, row]));

    const values = batch.map((entry) => {
      const previous = existing.get(entry.path);
      const nextSize = entry.size ?? 0;
      const nextModified = entry.modified?.getTime() ?? null;
      const previousModified = previous?.modified?.getTime() ?? null;
      if (
        !previous ||
        previous.deleted === 1 ||
        previous.size !== nextSize ||
        previousModified !== nextModified
      ) {
        changed.push(entry);
      }

      return {
        driveId: entry.driveId,
        animeId: entry.animeId ?? null,
        path: entry.path,
        name: entry.name,
        size: nextSize,
        type: entry.type,
        modified: entry.modified ?? null,
        firstSeenAt,
        deleted: 0,
      };
    });

    await withDeadlockRetry(
      () =>
        db
          .insert(fileIndex)
          .values(values)
          .onDuplicateKeyUpdate({
            set: {
              name: sql`VALUES(\`name\`)`,
              size: sql`VALUES(\`size\`)`,
              type: sql`VALUES(\`type\`)`,
              modified: sql`VALUES(\`modified\`)`,
              deleted: 0,
              indexedAt: sql`NOW()`,
              animeId: sql`VALUES(\`anime_id\`)`,
              // first_seen_at 不在这里更新：只有第一次 INSERT 才记录
            },
          }),
      { label: `file_index.upsert:${batch[0]?.driveId ?? "unknown"}` },
    );
  }

  return changed;
}

/**
 * 只处理 dirPath 的直接子项：把父目录本次列出的 currentPaths 与库中现存
 * active 直接子项对比，缺失的子项连同其整棵子树软删除。
 *
 * 不做「整棵父目录子树先删再恢复」：扫描中断时只会留下未访问到的子树，
 * 不会把已扫描成功的深层行误标为 deleted。
 */
export async function softDeleteStale(
  driveId: string,
  dirPath: string,
  currentPaths: string[]
): Promise<number> {
  const prefix = dirPrefix(dirPath);
  const current = new Set(currentPaths);

  const activeDirectChildren = await db
    .select({ path: fileIndex.path })
    .from(fileIndex)
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        eq(fileIndex.deleted, 0),
        like(fileIndex.path, `${prefix}%`),
        notLike(fileIndex.path, `${prefix}%/%`),
      ),
    );

  const missingChildren = activeDirectChildren
    .map((row) => row.path)
    .filter((path) => !current.has(path));

  let affectedRows = 0;
  for (const missingPath of missingChildren) {
    const result = await withDeadlockRetry(
      () =>
        db
          .update(fileIndex)
          .set({ deleted: 1 })
          .where(
            and(
              eq(fileIndex.driveId, driveId),
              eq(fileIndex.deleted, 0),
              or(
                eq(fileIndex.path, missingPath),
                like(fileIndex.path, `${missingPath}/%`),
              ),
            ),
          ),
      { label: `file_index.softDelete:${driveId}` },
    );
    affectedRows += result[0].affectedRows;
  }

  return affectedRows;
}

export async function setAnimeId(
  driveId: string,
  dirPath: string,
  animeId: number | null
): Promise<void> {
  await db
    .update(fileIndex)
    .set({ animeId })
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        like(fileIndex.path, `${dirPrefix(dirPath)}%`),
      ),
    );
}

export async function getStats(driveId: string) {
  const rows = await db
    .select({
      totalFiles: sql<number>`COUNT(CASE WHEN ${fileIndex.type} = 'file' THEN 1 END)`,
      totalDirs: sql<number>`COUNT(CASE WHEN ${fileIndex.type} = 'dir' THEN 1 END)`,
      deletedFiles: sql<number>`COUNT(CASE WHEN ${fileIndex.deleted} = 1 THEN 1 END)`,
      lastIndexedAt: fileIndex.indexedAt,
    })
    .from(fileIndex)
    .where(eq(fileIndex.driveId, driveId))
    .orderBy(asc(fileIndex.indexedAt))
    .limit(1);

  if (rows.length === 0) {
    return { totalFiles: 0, totalDirs: 0, deletedFiles: 0, lastIndexedAt: null };
  }

  return {
    totalFiles: Number(rows[0].totalFiles),
    totalDirs: Number(rows[0].totalDirs),
    deletedFiles: Number(rows[0].deletedFiles),
    lastIndexedAt: rows[0].lastIndexedAt,
  };
}

export interface ListIndexOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  parent?: string;
  sortBy?: "name" | "size" | "indexedAt" | "type";
  sortOrder?: "asc" | "desc";
  type?: "file" | "dir";
  deleted?: number;
}

export async function listIndex(
  driveId: string,
  options: ListIndexOptions = {}
): Promise<{ items: FileIndexRecord[]; total: number }> {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 20;
  const offset = (page - 1) * pageSize;

  const conditions: ReturnType<typeof eq>[] = [eq(fileIndex.driveId, driveId)];

  if (options.parent !== undefined) {
    const parentPrefix = options.parent ? `${options.parent}/` : "/";
    conditions.push(like(fileIndex.path, `${parentPrefix}%`));
    conditions.push(sql`${fileIndex.path} NOT LIKE ${`${parentPrefix}%/%`}`);
  }

  if (options.search) {
    conditions.push(like(fileIndex.name, `%${options.search}%`));
  }

  if (options.type) {
    conditions.push(eq(fileIndex.type, options.type));
  }

  if (options.deleted !== undefined) {
    conditions.push(eq(fileIndex.deleted, options.deleted));
  }

  const sortColumn = (() => {
    switch (options.sortBy) {
      case "size": return fileIndex.size;
      case "indexedAt": return fileIndex.indexedAt;
      case "type": return fileIndex.type;
      default: return fileIndex.name;
    }
  })();
  const direction = options.sortOrder === "desc" ? desc(sortColumn) : asc(sortColumn);

  const [items, countResult] = await Promise.all([
    db
      .select()
      .from(fileIndex)
      .where(and(...conditions))
      .orderBy(direction)
      .limit(pageSize)
      .offset(offset)
      .then((rows) => rows.map(mapRow)),
    db
      .select({ count: sql<number>`COUNT(*)` })
      .from(fileIndex)
      .where(and(...conditions))
      .then((rows) => Number(rows[0].count)),
  ]);

  return { items, total: countResult };
}

export async function touchIndexedAt(
  driveId: string,
  dirPath: string
): Promise<void> {
  await db
    .update(fileIndex)
    .set({ indexedAt: sql`NOW()` })
    .where(
      and(
        eq(fileIndex.driveId, driveId),
        like(fileIndex.path, `${dirPrefix(dirPath)}%`),
      ),
    );
}
