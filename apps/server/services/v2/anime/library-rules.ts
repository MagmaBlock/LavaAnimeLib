import { normalizeAnimeScope } from "../../../common/tools/anime-scope.js";
import { getSiteSetting, setSiteSetting } from "../site/setting.js";

/** 番剧自动识别规则存放在 settings 表，避免为少量开关新建表。 */
export const ANIME_LIBRARY_RULES_KEY = "anime_library_rules";

export interface AnimeLibraryRules {
  /** 扫描到新出现的番剧时自动新增 */
  autoAdd: boolean;
  /** 之前删除、现在又出现的番剧自动恢复 */
  autoRestore: boolean;
  /** 当前缺失的番剧自动标记删除 */
  autoMarkMissing: boolean;
  /** 不参与识别、恢复与缺失判断的 `年` 或 `年/分类` */
  excludedScopes: string[];
}

const DEFAULT_RULES: AnimeLibraryRules = {
  autoAdd: true,
  autoRestore: true,
  autoMarkMissing: false,
  excludedScopes: [],
};

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeExcludedScopes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const scopes: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const normalized = normalizeAnimeScope(item);
    if (normalized && !scopes.includes(normalized)) scopes.push(normalized);
  }
  return scopes;
}

function normalizeRules(value: unknown): AnimeLibraryRules {
  const source =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    autoAdd: readBoolean(source.autoAdd, DEFAULT_RULES.autoAdd),
    autoRestore: readBoolean(source.autoRestore, DEFAULT_RULES.autoRestore),
    autoMarkMissing: readBoolean(
      source.autoMarkMissing,
      DEFAULT_RULES.autoMarkMissing,
    ),
    excludedScopes: normalizeExcludedScopes(source.excludedScopes),
  };
}

export async function getAnimeLibraryRules(): Promise<AnimeLibraryRules> {
  return normalizeRules(await getSiteSetting(ANIME_LIBRARY_RULES_KEY));
}

export async function updateAnimeLibraryRules(
  input: Partial<AnimeLibraryRules>,
): Promise<AnimeLibraryRules> {
  if (input.excludedScopes !== undefined) {
    const invalid = input.excludedScopes.filter(
      (scope) => normalizeAnimeScope(scope) === null,
    );
    if (invalid.length > 0) {
      throw new Error(`排除范围格式无效: ${invalid.join(", ")}`);
    }
  }

  const current = await getAnimeLibraryRules();
  const next = normalizeRules({ ...current, ...input });
  await setSiteSetting(ANIME_LIBRARY_RULES_KEY, next);
  return next;
}
