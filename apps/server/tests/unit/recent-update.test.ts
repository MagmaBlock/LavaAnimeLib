import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { drives } from "../../common/database/schema/drive.js";
import { uploadMessage } from "../../common/database/schema/upload-message.js";
import {
  RECENT_UPDATE_SOURCE_KEY,
  getRecentUpdates,
  invalidateRecentUpdateCache,
} from "../../services/v2/anime/recent-update.js";
import { setSiteSetting } from "../../services/v2/site/setting.js";
import { getRecentUpdatesQuerySchema } from "../../schemas/v2/anime/recent-update/get.js";

const ANIME_A = "2026年/1月冬/测试番剧A 123456";
const OTHER_INDEX = "2026年/1月冬/不存在的番 999999";

function pathOf(name: string, index = ANIME_A): string {
  return `/${index}/${name}`;
}

async function addFile(
  driveId: string,
  name: string,
  firstSeenAt: Date,
  index = ANIME_A,
): Promise<void> {
  await db.insert(fileIndex).values({
    driveId,
    path: pathOf(name, index),
    name,
    size: 1024,
    type: "file",
    firstSeenAt,
  });
}

async function addLibraryDrive(id: string): Promise<void> {
  await db.insert(drives).values({
    id,
    name: id,
    description: "",
    type: "alist",
    config: {},
    enabled: 1,
    librarySync: 1,
    sortOrder: 50,
  });
}

async function reset(): Promise<void> {
  invalidateRecentUpdateCache();
  await db.execute(sql.raw("DELETE FROM file_index"));
  await db.execute(sql.raw("DELETE FROM drives WHERE id LIKE 'recent-%'"));
  await db.execute(sql.raw("DELETE FROM upload_message WHERE id >= 900000"));
  await db.execute(
    sql.raw("DELETE FROM settings WHERE `key` = 'recent_update_source'"),
  );
}

beforeEach(reset);
afterEach(reset);

describe("getRecentUpdates（文件索引来源）", () => {
  it("按 first_seen_at 倒序返回，并带番剧/海报信息", async () => {
    const older = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const newer = new Date(Date.now() - 60 * 60 * 1000);
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", older);
    await addFile("1A", "[Sakurato] 测试番剧A - 02.mkv", newer);

    const result = await getRecentUpdates(0, 10, false);

    expect(result).toHaveLength(2);
    expect(result[0].fileName).toContain("02");
    expect(result[1].fileName).toContain("01");
    expect(result[0].index).toBe(ANIME_A);
    expect(result[0].animeID).toBe(1);
    expect(result[0].anime?.title).toBe("测试番剧A");
    expect(result[0].anime?.images).toBeDefined();
    expect(result[0].parseResult.episode).toBe("2");
    expect(Math.floor(result[0].uploadTime.getTime() / 1000)).toBe(
      Math.floor(newer.getTime() / 1000),
    );
  });

  it("同一批入库时间相同时按集号升序，顺序稳定", async () => {
    const sameTime = new Date(Date.now() - 60 * 60 * 1000);
    await addFile("1A", "[Sakurato] 测试番剧A - 02.mkv", sameTime);
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", sameTime);

    const result = await getRecentUpdates(0, 10, false);

    expect(result.map((item) => item.parseResult.episode)).toEqual(["1", "2"]);
  });

  it("跨节点同一文件只显示一次，时间取最早", async () => {
    await addLibraryDrive("recent-lib");
    const earlier = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const later = new Date(Date.now() - 60 * 60 * 1000);
    await addFile("recent-lib", "[Sakurato] 测试番剧A - 01.mkv", earlier);
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", later);

    const result = await getRecentUpdates(0, 10, false);

    expect(result).toHaveLength(1);
    expect(Math.floor(result[0].uploadTime.getTime() / 1000)).toBe(
      Math.floor(earlier.getTime() / 1000),
    );
  });

  it("同集多版本：开关打开时合并并合并字幕组，关闭时分开", async () => {
    const now = new Date(Date.now() - 60 * 60 * 1000);
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", now);
    await addFile("1A", "[LoliHouse] 测试番剧A - 01.mkv", now);

    const merged = await getRecentUpdates(0, 10, true);
    expect(merged).toHaveLength(1);
    expect(merged[0].parseResult.groups.map((group) => group.result)).toEqual(
      expect.arrayContaining(["桜都字幕组", "LoliHouse 压制组"]),
    );

    invalidateRecentUpdateCache();
    const separate = await getRecentUpdates(0, 10, false);
    expect(separate).toHaveLength(2);
  });

  it("无集号文件照常显示，不填集数，也不与本篇第 1 集合并", async () => {
    const now = new Date(Date.now() - 60 * 60 * 1000);
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", now);
    await addFile("1A", "[Sakurato] 测试番剧A - SP01.mkv", now);

    const result = await getRecentUpdates(0, 10, true);

    expect(result).toHaveLength(2);
    const special = result.find((item) => item.fileName!.includes("SP01"))!;
    expect(special.parseResult.episode).toBeUndefined();
    expect(special.id).not.toBe(
      result.find((item) => item.parseResult.episode === "1")!.id,
    );
  });

  it("非视频文件被排除", async () => {
    await addFile("1A", "[Sakurato] 测试番剧A - 01.ass", new Date());

    const result = await getRecentUpdates(0, 10, false);
    expect(result).toHaveLength(0);
  });

  it("不参与番剧库同步的节点被排除", async () => {
    await db.insert(drives).values({
      id: "recent-archive",
      name: "recent-archive",
      description: "",
      type: "alist",
      config: {},
      enabled: 1,
      librarySync: 0,
      sortOrder: 60,
    });
    await addFile("recent-archive", "[Sakurato] 测试番剧A - 01.mkv", new Date());

    const result = await getRecentUpdates(0, 10, false);
    expect(result).toHaveLength(0);
  });

  it("匹配不到番剧的文件被隐藏", async () => {
    await addFile(
      "1A",
      "[Sakurato] 不存在的番 - 01.mkv",
      new Date(),
      OTHER_INDEX,
    );

    const result = await getRecentUpdates(0, 10, false);
    expect(result).toHaveLength(0);
  });

  it("60 秒缓存生效，invalidate 后能拿到新文件", async () => {
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", new Date());
    expect(await getRecentUpdates(0, 10, false)).toHaveLength(1);

    await addFile(
      "1A",
      "[Sakurato] 测试番剧A - 02.mkv",
      new Date(Date.now() + 1000),
    );
    expect(await getRecentUpdates(0, 10, false)).toHaveLength(1);

    invalidateRecentUpdateCache();
    expect(await getRecentUpdates(0, 10, false)).toHaveLength(2);
  });
});

describe("getRecentUpdates（上报表来源）", () => {
  beforeEach(async () => {
    await setSiteSetting(RECENT_UPDATE_SOURCE_KEY, "upload_message");
    invalidateRecentUpdateCache();
  });

  it("可以切回旧来源，并重新切回文件索引", async () => {
    await db.insert(uploadMessage).values({
      id: 900001,
      index: ANIME_A,
      animeID: 1,
      bangumiID: 123456,
      fileName: "[Sakurato] 测试番剧A - 09.mkv",
    });
    await addFile("1A", "[Sakurato] 测试番剧A - 01.mkv", new Date());

    const legacy = await getRecentUpdates(0, 20, false);
    expect(legacy.some((item) => item.id === 900001)).toBe(true);

    await setSiteSetting(RECENT_UPDATE_SOURCE_KEY, "file_index");
    invalidateRecentUpdateCache();
    const fromIndex = await getRecentUpdates(0, 20, false);
    expect(fromIndex.every((item) => item.id !== 900001)).toBe(true);
    expect(fromIndex[0].fileName).toContain("01.mkv");
  });

  it("缺少文件名的旧上报记录不会让接口报错", async () => {
    await db.insert(uploadMessage).values({
      id: 900002,
      index: ANIME_A,
      fileName: null,
    });

    const result = await getRecentUpdates(0, 20, false);
    expect(Array.isArray(result)).toBe(true);
    expect(result.every((item) => item.fileName != null)).toBe(true);
    expect(result.some((item) => item.id === 900002)).toBe(false);
  });
});

describe("getRecentUpdatesQuerySchema", () => {
  it("ignoreDuplicate 的字符串 false 应解析为 false", () => {
    expect(
      getRecentUpdatesQuerySchema.parse({ ignoreDuplicate: "false" })
        .ignoreDuplicate,
    ).toBe(false);
    expect(
      getRecentUpdatesQuerySchema.parse({ ignoreDuplicate: "true" })
        .ignoreDuplicate,
    ).toBe(true);
    expect(
      getRecentUpdatesQuerySchema.parse({ ignoreDuplicate: "0" })
        .ignoreDuplicate,
    ).toBe(false);
  });

  it("不传 ignoreDuplicate 时默认为 true", () => {
    expect(getRecentUpdatesQuerySchema.parse({}).ignoreDuplicate).toBe(true);
  });
});
