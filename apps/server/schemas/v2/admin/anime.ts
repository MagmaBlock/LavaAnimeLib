import { z } from "zod";
import { normalizeAnimeScope } from "../../../common/tools/anime-scope.js";

export const setEpisodeStartBodySchema = z.object({
  laID: z.number().int().positive(),
  /** episode_start 覆盖值; 当 manual=true 时必填且 >= 1 */
  episode_start: z.number().int().min(1).nullable().optional(),
  /** true = 手动覆盖并设置 episode_start; false = 恢复 auto 并立即重算 */
  manual: z.boolean().default(false),
}).refine(
  (v) => !v.manual || (typeof v.episode_start === "number" && v.episode_start >= 1),
  { message: "manual=true 时 episode_start 必须为 >= 1 的整数" }
);

export const getEpisodeStartQuerySchema = z.object({
  laID: z.coerce.number().int().positive(),
});

export const getAnimeAdminQuerySchema = z.object({
  laID: z.coerce.number().int().positive(),
});

export const getAnimesAdminByIdsBodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(500),
});

export const createAnimeBodySchema = z.object({
  year: z.string().trim().min(1).max(32),
  type: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(512),
  bgmid: z.string().trim().max(32).nullable().optional(),
  title: z.string().trim().max(512).nullable().optional(),
  nsfw: z.union([z.literal(0), z.literal(1)]).optional(),
  poster: z.string().trim().max(2048).nullable().optional(),
  episode_start: z.number().int().min(1).nullable().optional(),
});

export const deriveAnimeBodySchema = z.object({
  path: z.string().trim().min(3).max(2000),
});

export const animeIdBodySchema = z.object({
  laID: z.number().int().positive(),
});

export const batchRestoreAnimeBodySchema = z.object({
  laIDs: z.array(z.number().int().positive()).min(1).max(500),
});

export const adminAuditListQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(50),
  targetType: z.string().trim().max(32).optional(),
  action: z.string().trim().max(32).optional(),
});

export const listAnimeAdminQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
  /** 按 name / title / bgmid 模糊匹配; 纯数字时也按 laID 精确匹配 */
  search: z.string().trim().max(64).optional(),
  /** 0 = 仅正常, 1 = 仅已删除, 不传 = 全部 */
  deleted: z.coerce.number().int().min(0).max(1).optional(),
});

export const librarySelectionSchema = z.object({
  /** 新增条目: 目录 path */
  discovered: z.array(z.string().trim().min(1).max(2000)).max(5000).optional().default([]),
  /** 恢复条目: anime.id */
  restorable: z.array(z.number().int().positive()).max(5000).optional().default([]),
  /** 标记缺失条目: anime.id */
  missing: z.array(z.number().int().positive()).max(5000).optional().default([]),
  /** 名称不一致/疑似改名: anime.id（默认不在前端勾选） */
  renamed: z.array(z.number().int().positive()).max(5000).optional().default([]),
});

/** 手动执行：必须携带本次扫描的 jobId 与管理员勾选的条目。 */
export const librarySyncBodySchema = z.object({
  jobId: z.string().trim().min(1).max(100),
  selection: librarySelectionSchema,
});

export const libraryScanBodySchema = z.object({
  /** 不传 = 扫描全部参与番剧库同步的节点 */
  driveIds: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
});

export const libraryRulesBodySchema = z
  .object({
    autoAdd: z.boolean().optional(),
    autoRestore: z.boolean().optional(),
    autoMarkMissing: z.boolean().optional(),
    excludedScopes: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(120)
          .refine((value) => normalizeAnimeScope(value) !== null, {
            message: "范围格式应为 2026 或 2026年/10月秋",
          }),
      )
      .max(200)
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "至少需要提供一个设置项",
  });

/** 管理员可编辑字段; 全部 optional 以支持 PATCH 语义 */
export const updateAnimeBodySchema = z.object({
  laID: z.number().int().positive(),
  year: z.string().min(1).optional(),
  type: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  bgmid: z.string().nullable().optional(),
  nsfw: z.union([z.literal(0), z.literal(1)]).optional(),
  title: z.string().nullable().optional(),
  deleted: z.union([z.literal(0), z.literal(1)]).optional(),
  poster: z.string().nullable().optional(),
  views: z.number().int().min(0).optional(),
}).refine((v) => {
  const { laID, ...rest } = v;
  return Object.keys(rest).length > 0;
}, { message: "至少需要提供一个可编辑字段" });
