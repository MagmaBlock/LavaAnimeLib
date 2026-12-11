import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../common/database/connection.js";
import { anime } from "../../../common/database/schema/anime.js";
import { fileIndex } from "../../../common/database/schema/file-index.js";
import { drives } from "../../../common/database/schema/drive.js";
import { subjects } from "../../../common/database/schema/bangumi-subjects.js";
import { isAnimeScopeExcluded } from "../../../common/tools/anime-scope.js";
import {
  ANIME_BGMID_SENTINEL,
  ANIME_BGMID_SUFFIX_PATTERN,
  ANIME_DIR_DEPTH,
  ANIME_YEAR_PATTERN,
  buildAnimeGroupKey,
  buildAnimeIdentityKey,
  parseAnimeDirectory,
  type AnimeDirectory,
} from "../../../common/tools/anime-identity.js";
import { log } from "../../../common/tools/logger.js";
import { getAnimeLibraryRules } from "./library-rules.js";
import { recordAdminAudit } from "../admin/audit.js";

export { parseAnimeDirectory };
export type { AnimeDirectory };

/** 扫描健康阈值: 超过 24 小时视为陈旧 */
const SCAN_FRESH_MS = 24 * 60 * 60 * 1000;
const INSERT_BATCH_SIZE = 500;

const ANIME_TABLE_COLUMNS = {
  id: anime.id,
  year: anime.year,
  type: anime.type,
  name: anime.name,
  bgmid: anime.bgmid,
  title: anime.title,
  deleted: anime.deleted,
};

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

/** 同 bgmid、但目录名/年份/分类已变化的一等 diff。 */
export interface RenamedAnime {
  /** 既有 anime.id */
  id: number;
  /** 新目录 path */
  path: string;
  /** 修改前的行 */
  before: AnimeRowRef;
  /** 目录派生后的目标字段（title/nsfw 已按 Bangumi 缓存增强） */
  after: AnimeDirectory;
  reason: string;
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
  /** 同 bgmid、但目录名/年份/分类已变化；默认不勾选，需人工确认后应用改名 */
  renamed: RenamedAnime[];
  /** 年目录下无法自动解析的目录（按 path 跨节点去重） */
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
  /** 名称不一致/疑似改名条目使用 anime.id */
  renamed?: number[];
}

export interface LibrarySyncApplyResult {
  inserted: number;
  restored: number;
  markedMissing: number;
  renamed: number;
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
  renamed: RenamedAnime[];
}

let applying = false;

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
    const group = buildAnimeGroupKey(year, type);
    let driveSet = groupDrives.get(group);
    if (!driveSet) {
      driveSet = new Set<string>();
      groupDrives.set(group, driveSet);
    }
    driveSet.add(row.driveId);
    directoryKeys.add(buildAnimeIdentityKey(year, type, name));

    if (excluded) continue;

    const candidate = parseAnimeDirectory(row.path);
    if (candidate) {
      const key = buildAnimeIdentityKey(candidate.year, candidate.type, candidate.name);
      if (!candidates.has(key)) candidates.set(key, candidate);
      continue;
    }

    // 只报告看起来像年份目录下的问题目录, 避免根目录其他分类产生噪音
    if (ANIME_YEAR_PATTERN.test(year)) {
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
    const key = buildAnimeIdentityKey(row.year, row.type, row.name);
    const existing = rowByKey.get(key);
    // 同一归一化 key 存在重复行时优先保留有效行
    if (!existing || (existing.deleted === 1 && row.deleted === 0)) {
      rowByKey.set(key, row);
    }
    if (row.bgmid && row.bgmid !== ANIME_BGMID_SENTINEL) {
      const sameBgmid = rowsByBgmid.get(row.bgmid) ?? [];
      sameBgmid.push(row);
      rowsByBgmid.set(row.bgmid, sameBgmid);
    }
  }

  const subjectsByBgmid = await loadSubjectMetadata(
    [...candidates.values()].map((candidate) => candidate.bgmid),
  );

  const discovered: AnimeDirectory[] = [];
  const renamed: RenamedAnime[] = [];
  const renamedById = new Map<number, RenamedAnime>();
  for (const [key, candidate] of candidates) {
    if (rowByKey.has(key)) continue;

    if (candidate.bgmid !== ANIME_BGMID_SENTINEL) {
      const sameBgmid = rowsByBgmid.get(candidate.bgmid);
      const conflict = sameBgmid
        ?.slice()
        .sort((a, b) => a.deleted - b.deleted)
        .find(
          (row) => buildAnimeIdentityKey(row.year, row.type, row.name) !== key,
        );
      if (conflict) {
        const existingRename = renamedById.get(conflict.id);
        if (existingRename) {
          addUnmatched(
            candidate.path,
            `Bangumi ID ${candidate.bgmid} 同时对应多个目录（已匹配 ${existingRename.path}），请人工处理`,
            pathDriveIds.get(candidate.path) ?? [],
          );
          continue;
        }
        const after = enrichCandidate(candidate, subjectsByBgmid);
        const rename: RenamedAnime = {
          id: conflict.id,
          path: candidate.path,
          before: conflict,
          after,
          reason: `Bangumi ID ${candidate.bgmid} 对应 ${conflict.year}/${conflict.type}/${conflict.name}，目录名称/年份/分类已变化`,
        };
        renamed.push(rename);
        renamedById.set(conflict.id, rename);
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
      activeKeys.add(buildAnimeIdentityKey(row.year, row.type, row.name));
    }
  }

  const restorableKeys = new Set<string>();
  for (const row of rows) {
    const key = buildAnimeIdentityKey(row.year, row.type, row.name);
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

    const group = buildAnimeGroupKey(row.year, row.type);
    if (
      row.deleted === 0 &&
      !renamedById.has(row.id) &&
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
  renamed.sort((a, b) => a.id - b.id);

  return {
    discovered,
    restorable,
    missing,
    renamed,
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
export async function applyLibrarySync(operatorID = 0): Promise<LibrarySyncApplyResult> {
  const rules = await getAnimeLibraryRules();

  return withApplyLock(async () => {
    const preview = await previewLibrarySync({
      excludedScopes: rules.excludedScopes,
    });
    assertCanApply(preview);

    const selection = {
      discovered: rules.autoAdd
        ? preview.discovered.map((item) => item.path)
        : [],
      restorable: rules.autoRestore
        ? preview.restorable.map((row) => row.id)
        : [],
      missing: rules.autoMarkMissing
        ? preview.missing.map((row) => row.id)
        : [],
    };
    const result = await writeSelection(preview, selection, operatorID);
    await recordAdminAudit({
      operatorID,
      action: "library_sync",
      targetID: null,
      after: {
        mode: "auto",
        selection,
        inserted: result.inserted,
        restored: result.restored,
        markedMissing: result.markedMissing,
        renamed: result.renamed,
      },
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
 * 勾选项必须存在于本次识别结果中，否则整次请求拒绝且不写库。
 */
export async function applyLibrarySyncSelection(
  preview: LibrarySyncPreview,
  selection: LibrarySyncSelection,
  operatorID = 0,
): Promise<LibrarySyncApplyResult> {
  return withApplyLock(async () => {
    assertCanApply(preview);
    const result = await writeSelection(preview, selection, operatorID);
    await recordAdminAudit({
      operatorID,
      action: "library_sync",
      targetID: null,
      after: {
        mode: "manual",
        selection,
        inserted: result.inserted,
        restored: result.restored,
        markedMissing: result.markedMissing,
        renamed: result.renamed,
      },
    });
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
  const renamedById = new Map(preview.renamed.map((row) => [row.id, row]));

  const requestedDiscovered = [...new Set(selection.discovered ?? [])];
  const requestedRestorable = [...new Set(selection.restorable ?? [])];
  const requestedMissing = [...new Set(selection.missing ?? [])];
  const requestedRenamed = [...new Set(selection.renamed ?? [])];

  const unknown = [
    ...requestedDiscovered.filter((path) => !discoveredByPath.has(path)),
    ...requestedRestorable
      .filter((id) => !restorableById.has(id))
      .map((id) => String(id)),
    ...requestedMissing
      .filter((id) => !missingById.has(id))
      .map((id) => String(id)),
    ...requestedRenamed
      .filter((id) => !renamedById.has(id))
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
    renamed: requestedRenamed.map((id) => renamedById.get(id)!),
  };
}

async function writeSelection(
  preview: LibrarySyncPreview,
  selection: LibrarySyncSelection,
  operatorID = 0,
): Promise<{
  inserted: number;
  restored: number;
  markedMissing: number;
  renamed: number;
}> {
  const resolved = resolveSelection(preview, selection);

  // 先应用改名, 这样目标 key 冲突会在任何新增/恢复写入前被拒绝。
  let renamed = 0;
  for (const item of resolved.renamed) {
    const [current] = await db
      .select()
      .from(anime)
      .where(eq(anime.id, item.id))
      .limit(1);
    if (!current) {
      throw new LibrarySyncRejectedError(
        `番剧 laID ${item.id} 已不存在，请重新扫描`,
      );
    }

    const targetKey = buildAnimeIdentityKey(
      item.after.year,
      item.after.type,
      item.after.name,
    );
    const rows = (await db
      .select(ANIME_TABLE_COLUMNS)
      .from(anime)) as AnimeRowRef[];
    const keyConflict = rows.find(
      (row) =>
        row.id !== item.id &&
        buildAnimeIdentityKey(row.year, row.type, row.name) === targetKey,
    );
    if (keyConflict) {
      throw new LibrarySyncRejectedError(
        `改名目标 ${item.after.year}/${item.after.type}/${item.after.name} 已存在 (laID ${keyConflict.id})，请人工处理`,
      );
    }
    if (item.after.bgmid !== ANIME_BGMID_SENTINEL) {
      const bgmidConflict = rows.find(
        (row) => row.id !== item.id && row.bgmid === item.after.bgmid,
      );
      if (bgmidConflict) {
        throw new LibrarySyncRejectedError(
          `改名目标 Bangumi ID ${item.after.bgmid} 已被 laID ${bgmidConflict.id} 使用，请人工处理`,
        );
      }
    }

    await db
      .update(anime)
      .set({
        year: item.after.year,
        type: item.after.type,
        name: item.after.name,
        bgmid: item.after.bgmid,
        title: item.after.title,
        nsfw: item.after.nsfw,
      })
      .where(eq(anime.id, item.id));
    const [updated] = await db
      .select()
      .from(anime)
      .where(eq(anime.id, item.id))
      .limit(1);
    renamed++;
    log.info(
      `[番剧识别] 改名 laID ${item.id}: ${current.name} -> ${item.after.name}`,
    );
    if (operatorID !== undefined && updated) {
      await recordAdminAudit({
        operatorID,
        action: "library_rename",
        targetID: item.id,
        before: current,
        after: updated,
      });
    }
  }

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

  if (inserted || restored || markedMissing || renamed) {
    log.info(
      `[番剧识别] 完成: 新增 ${inserted}, 恢复 ${restored}, 标记缺失 ${markedMissing}, 改名 ${renamed}`,
    );
  } else {
    log.info("[番剧识别] 完成: 无变更");
  }

  return { inserted, restored, markedMissing, renamed };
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
  if (candidate.bgmid === ANIME_BGMID_SENTINEL) return candidate;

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
        .filter((bgmid) => bgmid !== ANIME_BGMID_SENTINEL)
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

  const key = buildAnimeIdentityKey(directory.year, directory.type, directory.name);
  return (
    rows.find((row) => buildAnimeIdentityKey(row.year, row.type, row.name) === key) ??
    null
  );
}

function explainUnmatchedDirectory(name: string): string {
  if (!ANIME_BGMID_SUFFIX_PATTERN.test(name)) {
    return "目录名未以 Bangumi ID 数字结尾";
  }
  return "目录名缺少可用的标题部分";
}
