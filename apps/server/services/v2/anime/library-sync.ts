import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { drives } from "../../../common/database/schema/drive.js";
import { subjects } from "../../../common/database/schema/bangumi-subjects.js";
import { isAnimeScopeExcluded } from "../../../common/tools/anime-scope.js";
import { log } from "../../../common/tools/logger.js";
import { getAnimeLibraryRules } from "./library-rules.js";

/** 年目录: 2024 / 2024年 */
const YEAR_PATTERN = /^\d{4}(?:年)?$/;
/** 番剧目录名末尾的 Bangumi ID */
const BGMID_SUFFIX_PATTERN = /(\d+)\s*$/;
/** 番剧目录在 file_index 中的固定层级: /年/分类/番剧 */
const ANIME_DIR_DEPTH = 3;

/** 非 Bangumi 作品的哨兵 ID, 不参与 Bangumi 缓存查询与同 ID 冲突检查 */
const SENTINEL_BGMID = "000000";
/** 扫描健康阈值: 超过 24 小时视为陈旧 */
const SCAN_FRESH_MS = 24 * 60 * 60 * 1000;
const INSERT_BATCH_SIZE = 500;

/** 可从目录名标题中剥离的技术标记; 只列白名单, 保留其它方括号内容 */
const TECHNICAL_TAG_PATTERN =
  /\[(?:NSFW|BDRip|Ma10p|WEBRip|HEVC|10bit|1080p|2160p)\]/gi;
const NSFW_TAG_PATTERN = /\[NSFW\]/i;

const ANIME_TABLE_COLUMNS = {
  id: anime.id,
  year: anime.year,
  type: anime.type,
  name: anime.name,
  bgmid: anime.bgmid,
  title: anime.title,
  deleted: anime.deleted,
};

export interface AnimeDirectory {
  /** 归一化目录路径 /年/分类/番剧 */
  path: string;
  year: string;
  type: string;
  name: string;
  bgmid: string;
  title: string;
  nsfw: 0 | 1;
}

export interface AnimeRowRef {
  id: number;
  year: string;
  type: string;
  name: string;
  bgmid: string | null;
  title: string | null;
  deleted: number;
}

export interface UnmatchedDirectory {
  path: string;
  reason: string;
  /** 该路径出现在哪些存储节点的索引中 */
  driveIds: string[];
}

export interface LibrarySyncPreview {
  /** 索引中存在、但 anime 表中没有的番剧目录 */
  discovered: AnimeDirectory[];
  /** anime 表中已标记删除、但索引中目录仍存在的番剧 */
  restorable: AnimeRowRef[];
  /**
   * anime 表中有效、但索引中找不到目录的番剧（仅诊断）。
   * 仅当该番剧所属的 年/分类 被本次参与识别的节点覆盖时才纳入。
   */
  missing: AnimeRowRef[];
  /** 年目录下无法自动解析、或同 bgmid 冲突的目录（按 path 跨节点去重） */
  unmatched: UnmatchedDirectory[];
  /** 参与识别的有效目录总数（跨 drive 去重） */
  directoryCount: number;
  /** 是否允许标记缺失（与 scanHealthy 同步） */
  canMarkMissing: boolean;
  /** 本次参与识别的节点最近一次扫描是否成功且新鲜 */
  scanHealthy: boolean;
  /** scanHealthy=false 时的人类可读原因 */
  blockedReason: string | null;
  /** 仅当 scanHealthy=true 时允许执行入库 */
  canApply: boolean;
}

export interface LibrarySyncPreviewOptions {
  /** 只识别这些存储节点（仍需 enabled=1 且 library_sync=1）；不传 = 全部库节点 */
  driveIds?: string[];
  /** 覆盖规则中的排除范围；不传则读取管理员规则 */
  excludedScopes?: string[];
}

/** 管理端勾选的条目；服务端会对照本次识别结果逐项核对。 */
export interface LibrarySyncSelection {
  /** 新增条目使用目录 path */
  discovered?: string[];
  /** 恢复条目使用 anime.id */
  restorable?: number[];
  /** 标记缺失条目使用 anime.id */
  missing?: number[];
}

export interface LibrarySyncApplyResult {
  inserted: number;
  restored: number;
  markedMissing: number;
  /** 自动流程未执行缺失标记时的原因 */
  missingSkippedReason: string | null;
  preview: LibrarySyncPreview;
}

export class LibrarySyncRejectedError extends Error {}

interface LibraryDriveHealthRow {
  id: string;
  lastScanAt: Date | null;
  lastScanOk: number | null;
  lastScanRows: number | null;
}

interface SubjectMetadata {
  name: string;
  nameCn: string | null;
  nsfw: number;
}

interface UnmatchedAccumulator {
  path: string;
  reason: string;
  driveIds: Set<string>;
}

interface ResolvedSelection {
  discovered: AnimeDirectory[];
  restorable: AnimeRowRef[];
  missing: AnimeRowRef[];
}

let applying = false;

function normalizeKeyPart(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function buildAnimeKey(year: string, type: string, name: string): string {
  return [year, type, name].map(normalizeKeyPart).join("/");
}

function buildGroupKey(year: string, type: string): string {
  return `${normalizeKeyPart(year)}/${normalizeKeyPart(type)}`;
}

function cleanDirectoryTitle(value: string): string {
  return value
    .replace(TECHNICAL_TAG_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 从番剧目录路径解析 year / type / name / bgmid / title / nsfw。
 * 只接受 /年/分类/番剧名+末尾数字 的固定结构。
 */
export function parseAnimeDirectory(path: string): AnimeDirectory | null {
  const segments = path.split("/").filter((segment) => segment.length > 0);
  if (segments.length !== ANIME_DIR_DEPTH) return null;

  const [year, type, name] = segments;
  if (!YEAR_PATTERN.test(year)) return null;

  const match = name.match(BGMID_SUFFIX_PATTERN);
  if (!match) return null;

  // 保留原始数字串: 生产库用 000000 作为非 Bangumi 作品哨兵
  const bgmid = match[1];

  const suffixIndex = match.index ?? name.length - match[0].length;
  const title = cleanDirectoryTitle(name.slice(0, suffixIndex));
  if (!title) return null;

  return {
    path: `/${year}/${type}/${name}`,
    year,
    type,
    name,
    bgmid,
    title,
    nsfw: NSFW_TAG_PATTERN.test(name) ? 1 : 0,
  };
}

/**
 * 对比 file_index 中的番剧目录与 anime 表, 生成识别结果。
 * 只使用 enabled=1 且 library_sync=1 的 drive; 不写库。
 */
export async function previewLibrarySync(
  options: LibrarySyncPreviewOptions = {},
): Promise<LibrarySyncPreview> {
  const excludedScopes =
    options.excludedScopes ??
    (await getAnimeLibraryRules()).excludedScopes;

  const libraryDrives = await listLibraryDrives(options.driveIds);
  const libraryDriveIDs = libraryDrives.map((drive) => drive.id);
  const { scanHealthy, blockedReason } = evaluateScanHealth(libraryDrives);
  const isExcluded = (year: string, type: string): boolean =>
    isAnimeScopeExcluded(year, type, excludedScopes);

  const indexRows =
    libraryDriveIDs.length === 0
      ? []
      : await listIndexedAnimeDirectories(libraryDriveIDs);
  const pathSet = new Set<string>();
  const pathDriveIds = new Map<string, Set<string>>();
  const groupDrives = new Map<string, Set<string>>();
  const directoryKeys = new Set<string>();
  const candidates = new Map<string, AnimeDirectory>();
  const unmatchedMap = new Map<string, UnmatchedAccumulator>();

  function addUnmatched(
    path: string,
    reason: string,
    driveIds: Iterable<string>,
  ): void {
    let entry = unmatchedMap.get(path);
    if (!entry) {
      entry = { path, reason, driveIds: new Set() };
      unmatchedMap.set(path, entry);
    }
    for (const driveId of driveIds) entry.driveIds.add(driveId);
  }

  for (const row of indexRows) {
    pathSet.add(row.path);
    let driveIds = pathDriveIds.get(row.path);
    if (!driveIds) {
      driveIds = new Set<string>();
      pathDriveIds.set(row.path, driveIds);
    }
    driveIds.add(row.driveId);

    const segments = row.path.split("/").filter((segment) => segment.length > 0);
    if (segments.length !== ANIME_DIR_DEPTH) continue;

    const [year, type, name] = segments;
    const excluded = isExcluded(year, type);
    const group = buildGroupKey(year, type);
    let driveSet = groupDrives.get(group);
    if (!driveSet) {
      driveSet = new Set<string>();
      groupDrives.set(group, driveSet);
    }
    driveSet.add(row.driveId);
    directoryKeys.add(buildAnimeKey(year, type, name));

    if (excluded) continue;

    const candidate = parseAnimeDirectory(row.path);
    if (candidate) {
      const key = buildAnimeKey(candidate.year, candidate.type, candidate.name);
      if (!candidates.has(key)) candidates.set(key, candidate);
      continue;
    }

    // 只报告看起来像年份目录下的问题目录, 避免根目录其他分类产生噪音
    if (YEAR_PATTERN.test(year)) {
      addUnmatched(row.path, explainUnmatchedDirectory(name), [row.driveId]);
    }
  }

  /**
   * 只有本次参与识别的节点都覆盖到的 年/分类 才适合判定缺失。
   * 手动只选部分节点时，未选中的节点不参与覆盖判定。
   */
  const completeGroups = new Set<string>();
  for (const [group, driveSet] of groupDrives) {
    if (
      libraryDriveIDs.length > 0 &&
      driveSet.size >= libraryDriveIDs.length
    ) {
      completeGroups.add(group);
    }
  }

  const rows = (await db.select(ANIME_TABLE_COLUMNS).from(anime)) as AnimeRowRef[];
  const rowByKey = new Map<string, AnimeRowRef>();
  const rowsByBgmid = new Map<string, AnimeRowRef[]>();

  for (const row of rows) {
    const key = buildAnimeKey(row.year, row.type, row.name);
    const existing = rowByKey.get(key);
    // 同一归一化 key 存在重复行时优先保留有效行
    if (!existing || (existing.deleted === 1 && row.deleted === 0)) {
      rowByKey.set(key, row);
    }
    if (row.bgmid && row.bgmid !== SENTINEL_BGMID) {
      const sameBgmid = rowsByBgmid.get(row.bgmid) ?? [];
      sameBgmid.push(row);
      rowsByBgmid.set(row.bgmid, sameBgmid);
    }
  }

  const subjectsByBgmid = await loadSubjectMetadata(
    [...candidates.values()].map((candidate) => candidate.bgmid),
  );

  const discovered: AnimeDirectory[] = [];
  for (const [key, candidate] of candidates) {
    if (rowByKey.has(key)) continue;

    if (candidate.bgmid !== SENTINEL_BGMID) {
      const sameBgmid = rowsByBgmid.get(candidate.bgmid);
      const conflict = sameBgmid?.find(
        (row) => buildAnimeKey(row.year, row.type, row.name) !== key,
      );
      if (conflict) {
        addUnmatched(
          candidate.path,
          `Bangumi ID ${candidate.bgmid} 已存在于 ${conflict.year}/${conflict.type}/${conflict.name}，疑似改名或重复，请人工确认`,
          pathDriveIds.get(candidate.path) ?? [],
        );
        continue;
      }
    }

    discovered.push(enrichCandidate(candidate, subjectsByBgmid));
  }

  const restorable: AnimeRowRef[] = [];
  const missing: AnimeRowRef[] = [];
  const activeKeys = new Set<string>();
  const missingKeys = new Set<string>();

  for (const row of rows) {
    if (row.deleted === 0) {
      activeKeys.add(buildAnimeKey(row.year, row.type, row.name));
    }
  }

  const restorableKeys = new Set<string>();
  for (const row of rows) {
    const key = buildAnimeKey(row.year, row.type, row.name);
    if (directoryKeys.has(key)) {
      // 同一 key 已有有效行时, 不自动恢复历史重复行
      if (
        row.deleted === 1 &&
        !activeKeys.has(key) &&
        !restorableKeys.has(key) &&
        !isExcluded(row.year, row.type)
      ) {
        restorable.push(row);
        restorableKeys.add(key);
      }
      continue;
    }

    const group = buildGroupKey(row.year, row.type);
    if (
      row.deleted === 0 &&
      completeGroups.has(group) &&
      !missingKeys.has(key) &&
      !isExcluded(row.year, row.type)
    ) {
      missing.push(row);
      missingKeys.add(key);
    }
  }

  const unmatched = [...unmatchedMap.values()]
    .map((entry) => ({
      path: entry.path,
      reason: entry.reason,
      driveIds: [...entry.driveIds].sort(),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  discovered.sort((a, b) => a.path.localeCompare(b.path));
  restorable.sort((a, b) => a.id - b.id);
  missing.sort((a, b) => a.id - b.id);

  return {
    discovered,
    restorable,
    missing,
    unmatched,
    directoryCount: pathSet.size,
    canMarkMissing: scanHealthy,
    scanHealthy,
    blockedReason,
    canApply: scanHealthy,
  };
}

/**
 * 自动流程：读取管理员规则，按开关新增 / 恢复 / 标记缺失。
 * 扫描健康检查未通过时拒绝任何写入。
 */
export async function applyLibrarySync(): Promise<LibrarySyncApplyResult> {
  const rules = await getAnimeLibraryRules();

  return withApplyLock(async () => {
    const preview = await previewLibrarySync({
      excludedScopes: rules.excludedScopes,
    });
    assertCanApply(preview);

    const result = await writeSelection(preview, {
      discovered: rules.autoAdd
        ? preview.discovered.map((item) => item.path)
        : [],
      restorable: rules.autoRestore
        ? preview.restorable.map((row) => row.id)
        : [],
      missing: rules.autoMarkMissing
        ? preview.missing.map((row) => row.id)
        : [],
    });

    const missingSkippedReason = rules.autoMarkMissing
      ? null
      : "管理员未开启「缺失自动标记」";
    if (!rules.autoMarkMissing && preview.missing.length > 0) {
      log.info(
        `[番剧识别] 缺失自动标记未开启, 跳过 ${preview.missing.length} 部`,
      );
    }

    return { ...result, missingSkippedReason, preview };
  });
}

/**
 * 手动流程：只写入管理员勾选的条目。
 * 勾选项必须存在于本次扫描结果中，否则整次请求拒绝且不写库。
 */
export async function applyLibrarySyncSelection(
  preview: LibrarySyncPreview,
  selection: LibrarySyncSelection,
): Promise<LibrarySyncApplyResult> {
  return withApplyLock(async () => {
    assertCanApply(preview);
    const result = await writeSelection(preview, selection);
    return { ...result, missingSkippedReason: null, preview };
  });
}

async function withApplyLock<T>(run: () => Promise<T>): Promise<T> {
  if (applying) {
    throw new LibrarySyncRejectedError("已有识别任务正在执行");
  }
  applying = true;
  try {
    return await run();
  } finally {
    applying = false;
  }
}

function assertCanApply(preview: LibrarySyncPreview): void {
  if (!preview.canApply) {
    throw new LibrarySyncRejectedError(
      preview.blockedReason ?? "扫描健康检查未通过，暂不允许入库",
    );
  }
}

function resolveSelection(
  preview: LibrarySyncPreview,
  selection: LibrarySyncSelection,
): ResolvedSelection {
  const discoveredByPath = new Map(
    preview.discovered.map((item) => [item.path, item]),
  );
  const restorableById = new Map(
    preview.restorable.map((row) => [row.id, row]),
  );
  const missingById = new Map(preview.missing.map((row) => [row.id, row]));

  const requestedDiscovered = [...new Set(selection.discovered ?? [])];
  const requestedRestorable = [...new Set(selection.restorable ?? [])];
  const requestedMissing = [...new Set(selection.missing ?? [])];

  const unknown = [
    ...requestedDiscovered.filter((path) => !discoveredByPath.has(path)),
    ...requestedRestorable
      .filter((id) => !restorableById.has(id))
      .map((id) => String(id)),
    ...requestedMissing
      .filter((id) => !missingById.has(id))
      .map((id) => String(id)),
  ];
  if (unknown.length > 0) {
    const sample = unknown.slice(0, 5).join(", ");
    throw new LibrarySyncRejectedError(
      `提交的条目不在本次识别结果中: ${sample}${unknown.length > 5 ? " 等" : ""}，请重新扫描`,
    );
  }

  if (requestedMissing.length > 0 && !preview.canMarkMissing) {
    throw new LibrarySyncRejectedError(
      "本次扫描未通过健康检查，不能标记缺失",
    );
  }

  return {
    discovered: requestedDiscovered.map(
      (path) => discoveredByPath.get(path)!,
    ),
    restorable: requestedRestorable.map((id) => restorableById.get(id)!),
    missing: requestedMissing.map((id) => missingById.get(id)!),
  };
}

async function writeSelection(
  preview: LibrarySyncPreview,
  selection: LibrarySyncSelection,
): Promise<{
  inserted: number;
  restored: number;
  markedMissing: number;
}> {
  const resolved = resolveSelection(preview, selection);

  let inserted = 0;
  const pending: Array<typeof anime.$inferInsert> = [];

  const flush = async (): Promise<void> => {
    if (pending.length === 0) return;
    const batch = pending.splice(0, pending.length);
    await db.insert(anime).values(batch);
    inserted += batch.length;
    for (const row of batch) {
      log.info(
        `[番剧识别] 新入库 ${row.year}/${row.type}/${row.name} (bgm${row.bgmid})`,
      );
    }
  };

  for (const directory of resolved.discovered) {
    // 再次确认, 避免并发任务在 preview 后插入相同目录
    const existing = await findAnimeRow(directory);
    if (existing) continue;

    pending.push({
      year: directory.year,
      type: directory.type,
      name: directory.name,
      bgmid: directory.bgmid,
      title: directory.title,
      nsfw: directory.nsfw,
      deleted: 0,
    });

    if (pending.length >= INSERT_BATCH_SIZE) await flush();
  }
  await flush();

  let restored = 0;
  for (const row of resolved.restorable) {
    const [result] = await db
      .update(anime)
      .set({ deleted: 0 })
      .where(and(eq(anime.id, row.id), eq(anime.deleted, 1)));
    if (result.affectedRows > 0) {
      restored++;
      log.info(`[番剧识别] 恢复番剧 ${row.name} (laID ${row.id})`);
    }
  }

  let markedMissing = 0;
  for (const row of resolved.missing) {
    const [result] = await db
      .update(anime)
      .set({ deleted: 1 })
      .where(and(eq(anime.id, row.id), eq(anime.deleted, 0)));
    if (result.affectedRows > 0) {
      markedMissing++;
      log.info(`[番剧识别] 标记缺失 ${row.name} (laID ${row.id})`);
    }
  }

  if (inserted || restored || markedMissing) {
    log.info(
      `[番剧识别] 完成: 新增 ${inserted}, 恢复 ${restored}, 标记缺失 ${markedMissing}`,
    );
  } else {
    log.info("[番剧识别] 完成: 无变更");
  }

  return { inserted, restored, markedMissing };
}

function evaluateScanHealth(drives: LibraryDriveHealthRow[]): {
  scanHealthy: boolean;
  blockedReason: string | null;
} {
  if (drives.length === 0) {
    return {
      scanHealthy: false,
      blockedReason: "没有启用且参与番剧库同步的存储节点",
    };
  }

  const reasons: string[] = [];
  for (const drive of drives) {
    if (drive.lastScanOk === 0) {
      reasons.push(`节点 ${drive.id} 最近一次扫描失败`);
      continue;
    }
    if (drive.lastScanOk !== 1 || !drive.lastScanAt) {
      reasons.push(`节点 ${drive.id} 尚未完成扫描`);
      continue;
    }
    if (Date.now() - drive.lastScanAt.getTime() > SCAN_FRESH_MS) {
      reasons.push(`节点 ${drive.id} 的索引超过 24 小时未更新`);
    }
    if (drive.lastScanRows === null || drive.lastScanRows < 0) {
      reasons.push(`节点 ${drive.id} 的索引条目数无效`);
    }
  }

  return reasons.length === 0
    ? { scanHealthy: true, blockedReason: null }
    : { scanHealthy: false, blockedReason: reasons.join("；") };
}

function enrichCandidate(
  candidate: AnimeDirectory,
  subjectsByBgmid: Map<string, SubjectMetadata>,
): AnimeDirectory {
  if (candidate.bgmid === SENTINEL_BGMID) return candidate;

  const subject = subjectsByBgmid.get(candidate.bgmid);
  const title =
    subject?.nameCn?.trim() || subject?.name?.trim() || candidate.title;
  const nsfw = candidate.nsfw === 1 || subject?.nsfw === 1 ? 1 : 0;

  return { ...candidate, title, nsfw };
}

async function loadSubjectMetadata(
  bgmids: string[],
): Promise<Map<string, SubjectMetadata>> {
  const numericBgmids = [
    ...new Set(
      bgmids
        .filter((bgmid) => bgmid !== SENTINEL_BGMID)
        .map((bgmid) => Number(bgmid))
        .filter((bgmid) => Number.isSafeInteger(bgmid) && bgmid > 0),
    ),
  ];

  if (numericBgmids.length === 0) return new Map();

  const rows = await db
    .select({
      bgmid: subjects.bgmid,
      name: subjects.name,
      nameCn: subjects.name_cn,
      nsfw: subjects.nsfw,
    })
    .from(subjects)
    .where(inArray(subjects.bgmid, numericBgmids));

  return new Map(
    rows.map((row) => [
      String(row.bgmid),
      { name: row.name, nameCn: row.nameCn, nsfw: row.nsfw },
    ]),
  );
}

async function listLibraryDrives(
  driveIds?: string[],
): Promise<LibraryDriveHealthRow[]> {
  if (driveIds && driveIds.length === 0) return [];

  const conditions = [eq(drives.enabled, 1), eq(drives.librarySync, 1)];
  if (driveIds) conditions.push(inArray(drives.id, driveIds));

  return db
    .select({
      id: drives.id,
      lastScanAt: drives.lastScanAt,
      lastScanOk: drives.lastScanOk,
      lastScanRows: drives.lastScanRows,
    })
    .from(drives)
    .where(and(...conditions));
}

async function listIndexedAnimeDirectories(
  driveIds: string[],
): Promise<Array<{ driveId: string; path: string }>> {
  if (driveIds.length === 0) return [];

  const rows = await db
    .select({ driveId: fileIndex.driveId, path: fileIndex.path })
    .from(fileIndex)
    .innerJoin(drives, eq(fileIndex.driveId, drives.id))
    .where(
      and(
        eq(fileIndex.type, "dir"),
        eq(fileIndex.deleted, 0),
        eq(drives.enabled, 1),
        eq(drives.librarySync, 1),
        inArray(fileIndex.driveId, driveIds),
        sql`CHAR_LENGTH(${fileIndex.path}) - CHAR_LENGTH(REPLACE(${fileIndex.path}, '/', '')) = ${ANIME_DIR_DEPTH}`,
      ),
    );

  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${row.driveId}\u0000${row.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function findAnimeRow(
  directory: AnimeDirectory,
): Promise<AnimeRowRef | null> {
  const rows = (await db
    .select(ANIME_TABLE_COLUMNS)
    .from(anime)
    .where(eq(anime.year, directory.year))) as AnimeRowRef[];

  const key = buildAnimeKey(directory.year, directory.type, directory.name);
  return (
    rows.find((row) => buildAnimeKey(row.year, row.type, row.name) === key) ??
    null
  );
}

function explainUnmatchedDirectory(name: string): string {
  if (!BGMID_SUFFIX_PATTERN.test(name)) {
    return "目录名未以 Bangumi ID 数字结尾";
  }
  return "目录名缺少可用的标题部分";
}
