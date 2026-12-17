import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { drives } from "../../common/database/schema/drive.js";
import { anime } from "../../common/database/schema/anime.js";
import {
  getRecentUpdates,
  invalidateRecentUpdateCache,
} from "../../services/v2/anime/recent-update.js";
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

async function addNestedFile(
  driveId: string,
  relativePath: string,
  name: string,
  firstSeenAt: Date,
  index = ANIME_A,
): Promise<void> {
  await db.insert(fileIndex).values({
    driveId,
    path: `/${index}/${relativePath}`,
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

async function addAnime(
  indexName: string,
  episodeStart: number | null,
): Promise<void> {
  const [year, type, name] = indexName.split("/");
  await db.insert(anime).values({
    year,
    type,
    name,
    title: name,
    bgmid: null,
    episode_start: episodeStart,
  });
}

async function reset(): Promise<void> {
  invalidateRecentUpdateCache();
  await db.execute(sql.raw("DELETE FROM file_index"));
  await db.execute(sql.raw("DELETE FROM drives WHERE id LIKE 'recent-%'"));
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

  it("多季绝对集号不被单季总集数过滤，未收录发布组也不当标题", async () => {
    const now = new Date(Date.now() - 60 * 60 * 1000);
    const names = [
      "[ANi] 黑色五葉草 Season 2 - 171 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
      "[ANi] 黑色五葉草 Season 2 - 180 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
      "[Dynamis One] Black Clover 2nd Season - 175 (Baha 1920x1080 AVC AAC MP4) [CB0FAB90].mp4",
      "[Studio GreenTea] Kusuriya no Hitorigoto [52][WebRip][HEVC-10bit 1080p AAC][JPSC].mkv",
      "【10月】与暗黑召唤师秘密恋爱中 10【完全无修版】.mkv",
      "[WMSUB][Detective Conan Movie 28][One-eyed Flashback][BDRip][GB][1080P].mp4",
      "[Sakurato] 测试番剧A 01-12 合集.mkv",
    ];
    for (const name of names) await addFile("1A", name, now);

    const result = await getRecentUpdates(0, names.length, false);
    const byName = new Map(result.map((item) => [item.fileName!, item]));

    const blackClover = byName.get(names[0])!;
    expect(blackClover.parseResult.episode).toBe("171");
    expect(blackClover.parseResult.animeTitle).toBe("黑色五葉草 Season 2");
    expect(blackClover.parseResult.groups.map((group) => group.result)).toEqual([
      "ANi",
    ]);

    expect(byName.get(names[1])!.parseResult.episode).toBe("180");

    const dynamisOne = byName.get(names[2])!;
    expect(dynamisOne.parseResult.episode).toBe("175");
    expect(dynamisOne.parseResult.animeTitle).toBe("Black Clover 2nd Season");
    expect(dynamisOne.parseResult.groups.map((group) => group.result)).toEqual([
      "Dynamis One",
    ]);

    const greenTea = byName.get(names[3])!;
    expect(greenTea.parseResult.episode).toBe("52");
    expect(greenTea.parseResult.animeTitle).toBe("Kusuriya no Hitorigoto");
    expect(greenTea.parseResult.groups.map((group) => group.result)).toEqual([
      "Studio GreenTea",
    ]);

    const seasonMarker = byName.get(names[4])!;
    expect(seasonMarker.parseResult.episode).toBe("10");
    expect(seasonMarker.parseResult.animeTitle).toBe("与暗黑召唤师秘密恋爱中");
    expect(seasonMarker.parseResult.groups).toEqual([]);

    const movie = byName.get(names[5])!;
    expect(movie.parseResult.episode).toBeUndefined();
    expect(movie.anime?.title).toBe("测试番剧A");

    expect(byName.get(names[6])!.parseResult.episode).toBeUndefined();

    for (const item of result) {
      expect(item.anime?.title).toBe("测试番剧A");
    }
  });

  it("合集子目录内 12 集正片保留集号，同集不同字幕组仍正常合并去重", async () => {
    const animeIndex = "2026年/4月春/日本三国 623851";
    const folder =
      "[亿次研同好会&三明治摆烂组] 日本三国 [01-12 修正合集][简日内嵌][WebRip H264 8bit 1080P AAC]";
    const nameOf = (episode: number) =>
      `[Billion Meta Lab&smzase] Nippon Sangoku - S01E${String(episode).padStart(2, "0")} - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4`;
    const otherGroupFolder = "[三明治摆烂组×亿次研同好会] 日本三国 [01-12 修正合集]";
    const otherGroupName =
      "[Other Group] Nippon Sangoku - S01E05 - [CHS][1080P].mp4";
    const collectionFile = "日本三国 [01-12 修正合集].mp4";
    const base = Date.now() - 60 * 60 * 1000;

    await db.delete(anime).where(eq(anime.name, "日本三国 623851"));
    await addAnime(animeIndex, 1);

    try {
      for (let episode = 1; episode <= 12; episode++) {
        const name = nameOf(episode);
        await addNestedFile(
          "1A",
          `${folder}/${name}`,
          name,
          new Date(base + episode * 1000),
          animeIndex,
        );
      }
      await addNestedFile(
        "1A",
        `${otherGroupFolder}/${otherGroupName}`,
        otherGroupName,
        new Date(base + 5500),
        animeIndex,
      );
      await addNestedFile(
        "1A",
        collectionFile,
        collectionFile,
        new Date(base + 20 * 1000),
        animeIndex,
      );

      const merged = await getRecentUpdates(0, 30, true);
      const mergedForAnime = merged.filter((item) => item.index === animeIndex);
      // 12 集正片 + 1 个无单集号的单文件合集；同集不同字幕组合并成一张卡
      expect(mergedForAnime).toHaveLength(13);
      const episodes = mergedForAnime
        .filter((item) => item.parseResult.episode != null)
        .map((item) => item.parseResult.episode!)
        .sort((a, b) => Number(a) - Number(b));
      expect(episodes).toEqual(
        Array.from({ length: 12 }, (_, index) => String(index + 1)),
      );

      for (const record of mergedForAnime) {
        if (record.parseResult.episode == null) continue;
        expect(record.parseResult.animeTitle).toBe("Nippon Sangoku");
        expect(record.fileName).toContain("Nippon Sangoku");
        expect(record.parseResult.groups.length).toBeGreaterThanOrEqual(2);
      }

      const episode5 = mergedForAnime.find(
        (item) => item.parseResult.episode === "5",
      )!;
      expect(episode5.fileName).toBe(nameOf(5));
      expect(
        episode5.parseResult.groups.some(
          (group) => group.raw === "Other Group" || group.result === "Other Group",
        ),
      ).toBe(true);
      expect(
        episode5.parseResult.groups.map((group) => group.result),
      ).toEqual(expect.arrayContaining(["亿次研同好会", "smzase"]));

      const singleCollection = mergedForAnime.find(
        (item) => item.fileName === collectionFile,
      )!;
      expect(singleCollection.parseResult.episode).toBeUndefined();
      expect(singleCollection.id).not.toBe(
        mergedForAnime.find((item) => item.parseResult.episode === "1")!.id,
      );

      invalidateRecentUpdateCache();
      const separate = await getRecentUpdates(0, 30, false);
      const separateForAnime = separate.filter(
        (item) => item.index === animeIndex,
      );
      expect(separateForAnime).toHaveLength(14);
      expect(
        separateForAnime.filter((item) => item.parseResult.episode === "5"),
      ).toHaveLength(2);
      expect(
        separateForAnime.filter((item) => item.parseResult.episode == null),
      ).toHaveLength(1);
    } finally {
      await db.delete(anime).where(eq(anime.name, "日本三国 623851"));
    }
  });

  it("双编号按 episode_start 判断 A/B 编号方式，并标记未知编号", async () => {
    const knownIndex = "2026年/1月冬/双编号测试番 900001";
    const noStartIndex = "2026年/1月冬/无起始集测试番 900002";
    await addAnime(knownIndex, 49);
    await addAnime(noStartIndex, null);

    const seasonFirst =
      "[Kusuriya no Hitorigoto S3][05_53][1080p].mkv";
    const seasonSecond =
      "[Kusuriya no Hitorigoto S3][07_55][1080p].mkv";
    const unknownNumbering =
      "[Kusuriya no Hitorigoto S3][12_24][1080p].mkv";

    try {
      const now = new Date(Date.now() - 60 * 60 * 1000);
      await addFile("1A", seasonFirst, now, knownIndex);
      await addFile(
        "1A",
        seasonSecond,
        new Date(now.getTime() - 1000),
        knownIndex,
      );
      await addFile(
        "1A",
        unknownNumbering,
        new Date(now.getTime() - 2000),
        knownIndex,
      );
      await addFile(
        "1A",
        seasonFirst,
        new Date(now.getTime() - 3000),
        noStartIndex,
      );

      const result = await getRecentUpdates(0, 10, false);
      const byKey = new Map(
        result.map((item) => [`${item.index}|${item.fileName}`, item]),
      );

      const knownFirst = byKey.get(`${knownIndex}|${seasonFirst}`)!;
      expect(knownFirst.parseResult.episode).toBe("53");
      expect(knownFirst.parseResult.episodeUncertain).toBeUndefined();

      const knownSecond = byKey.get(`${knownIndex}|${seasonSecond}`)!;
      expect(knownSecond.parseResult.episode).toBe("55");
      expect(knownSecond.parseResult.episodeUncertain).toBeUndefined();

      const unknown = byKey.get(`${knownIndex}|${unknownNumbering}`)!;
      expect(unknown.parseResult.episode).toBe("60");
      expect(unknown.parseResult.episodeUncertain).toBe(true);

      const noStart = byKey.get(`${noStartIndex}|${seasonFirst}`)!;
      expect(noStart.parseResult.episode).toBe("5");
      expect(noStart.parseResult.episodeUncertain).toBe(true);
    } finally {
      await db.delete(anime).where(eq(anime.name, "双编号测试番 900001"));
      await db.delete(anime).where(eq(anime.name, "无起始集测试番 900002"));
    }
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
