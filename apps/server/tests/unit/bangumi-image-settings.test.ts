import { describe, it, expect, afterAll, afterEach } from "vitest";
import { ZodError } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { subjects } from "../../common/database/schema/bangumi-subjects.js";
import { anime } from "../../common/database/schema/anime.js";
import {
  BANGUMI_IMAGE_SETTINGS_KEY,
  getBangumiImageSettings,
  invalidateBangumiImageSettingsCache,
  updateBangumiImageSettings,
} from "../../services/v2/bangumi/image-settings.js";
import { settings } from "../../common/database/schema/settings.js";
import { parseAnime } from "../../services/v2/parser/anime.js";

const originalUrl = "https://example.com/large.jpg";
const bangumiUrl = "https://lain.bgm.tv/pic/cover/l/17/c7/554779_oPitO.jpg";

async function resetSettings() {
  await updateBangumiImageSettings({
    enabled: false,
    baseUrl: "https://lain.bgm.tv",
    size: "large",
    suffix: "",
  });
  invalidateBangumiImageSettingsCache();
}

afterEach(async () => {
  await resetSettings();
});

afterAll(async () => {
  await resetSettings();
});

describe("getBangumiImageSettings", () => {
  it("未配置时返回默认值（关闭、large、原站地址）", async () => {
    await db.delete(settings).where(eq(settings.key, BANGUMI_IMAGE_SETTINGS_KEY));
    invalidateBangumiImageSettingsCache();
    const current = await getBangumiImageSettings();
    expect(current.enabled).toBe(false);
    expect(current.size).toBe("large");
    expect(current.baseUrl).toBe("https://lain.bgm.tv");
  });
});

describe("updateBangumiImageSettings", () => {
  it("保存后应回显配置，并去掉基础地址末尾斜杠", async () => {
    const saved = await updateBangumiImageSettings({
      enabled: true,
      baseUrl: "https://images.example.com/bgm/",
      size: "common",
      suffix: "/poster",
    });
    expect(saved).toEqual({
      enabled: true,
      baseUrl: "https://images.example.com/bgm",
      size: "common",
      suffix: "/poster",
    });
    expect(await getBangumiImageSettings()).toEqual(saved);
  });

  it("不合法的镜像地址应被拒绝", async () => {
    await expect(
      updateBangumiImageSettings({ enabled: true, baseUrl: "not-a-url" })
    ).rejects.toThrow(ZodError);
    await expect(
      updateBangumiImageSettings({ enabled: true, baseUrl: "ftp://images.example.com" })
    ).rejects.toThrow(ZodError);
    await expect(
      updateBangumiImageSettings({ enabled: true, baseUrl: "https://images.example.com/?q=1" })
    ).rejects.toThrow(ZodError);
  });

  it("开启镜像时镜像地址不能为空", async () => {
    await expect(
      updateBangumiImageSettings({ enabled: true, baseUrl: "" })
    ).rejects.toThrow(ZodError);
  });

  it("不合法的后缀应被拒绝", async () => {
    await expect(
      updateBangumiImageSettings({ suffix: "poster" })
    ).rejects.toThrow(ZodError);
    await expect(
      updateBangumiImageSettings({ suffix: "/poster image" })
    ).rejects.toThrow(ZodError);
  });
});

describe("parseAnime 封面图地址", () => {
  it("关闭时保持 Bangumi 原站地址，开启时替换并追加后缀", async () => {
    await db
      .update(subjects)
      .set({ image_large: bangumiUrl })
      .where(eq(subjects.bgmid, 123456));

    try {
      const [animeRow] = await db.select().from(anime).where(eq(anime.id, 1));

      await resetSettings();
      const disabled = await parseAnime(animeRow);
      expect(disabled[0].images.large).toBe(bangumiUrl);
      expect(disabled[0].images.poster).toBe(bangumiUrl);

      await updateBangumiImageSettings({
        enabled: true,
        baseUrl: "https://images.example.com/bgm/",
        size: "small",
        suffix: "/poster",
      });

      const enabled = await parseAnime(animeRow);
      expect(enabled[0].images.large).toBe(
        "https://images.example.com/bgm/pic/cover/s/17/c7/554779_oPitO.jpg"
      );
      expect(enabled[0].images.poster).toBe(
        "https://images.example.com/bgm/pic/cover/s/17/c7/554779_oPitO.jpg/poster"
      );
    } finally {
      await db
        .update(subjects)
        .set({ image_large: originalUrl })
        .where(eq(subjects.bgmid, 123456));
    }
  });
});
