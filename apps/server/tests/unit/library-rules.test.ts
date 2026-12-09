import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { settings } from "../../common/database/schema/settings.js";
import {
  isAnimeScopeExcluded,
  normalizeAnimeScope,
} from "../../common/tools/anime-scope.js";
import {
  ANIME_LIBRARY_RULES_KEY,
  getAnimeLibraryRules,
  updateAnimeLibraryRules,
} from "../../services/v2/anime/library-rules.js";

async function clearRules() {
  await db.delete(settings).where(eq(settings.key, ANIME_LIBRARY_RULES_KEY));
}

beforeEach(clearRules);
afterEach(clearRules);

describe("anime scope", () => {
  it("应规范年份与年/分类范围", () => {
    expect(normalizeAnimeScope("2026年/10月秋")).toBe("2026/10月秋");
    expect(normalizeAnimeScope(" 2026 / 10月秋 ")).toBe("2026/10月秋");
    expect(normalizeAnimeScope("2026年")).toBe("2026");
    expect(normalizeAnimeScope("2026年/10月秋/extra")).toBeNull();
    expect(normalizeAnimeScope("其他/10月秋")).toBeNull();
  });

  it("只跳过命中的年份或年/分类", () => {
    const scopes = ["2026", "2025/10月秋"];
    expect(isAnimeScopeExcluded("2026年", "1月冬", scopes)).toBe(true);
    expect(isAnimeScopeExcluded("2025", "10月秋", scopes)).toBe(true);
    expect(isAnimeScopeExcluded("2025年", "1月冬", scopes)).toBe(false);
    expect(isAnimeScopeExcluded("2024年", "10月秋", scopes)).toBe(false);
  });
});

describe("anime library rules", () => {
  it("默认开启新增与恢复、关闭缺失标记", async () => {
    expect(await getAnimeLibraryRules()).toEqual({
      autoAdd: true,
      autoRestore: true,
      autoMarkMissing: false,
      excludedScopes: [],
    });
  });

  it("应持久化规则并规范化排除范围", async () => {
    const saved = await updateAnimeLibraryRules({
      autoAdd: false,
      autoMarkMissing: true,
      excludedScopes: ["2026年/10月秋", "2026/10月秋", "2019年"],
    });

    expect(saved).toEqual({
      autoAdd: false,
      autoRestore: true,
      autoMarkMissing: true,
      excludedScopes: ["2026/10月秋", "2019"],
    });
    expect(await getAnimeLibraryRules()).toEqual(saved);
  });

  it("非法排除范围应拒绝保存", async () => {
    await expect(
      updateAnimeLibraryRules({ excludedScopes: ["2026/10月秋/extra"] }),
    ).rejects.toThrow("排除范围格式无效");
  });
});
