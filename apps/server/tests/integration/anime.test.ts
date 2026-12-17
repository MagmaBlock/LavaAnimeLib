import { describe, it, expect } from "vitest";
import supertest from "supertest";
import { eq, inArray } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { anime } from "../../common/database/schema/anime.js";
import { fileIndex } from "../../common/database/schema/file-index.js";
import { invalidateRecentUpdateCache } from "../../services/v2/anime/recent-update.js";

const request = supertest(app);

describe("GET /v2/anime/get", () => {
  it("存在 ID 应返回 200 + 番剧数据", async () => {
    const res = await request.get("/v2/anime/get").query({ id: 1 });
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    expect(res.body.data.id).toBe(1);
    expect(res.body.data.title).toBe("测试番剧A");
    expect(res.body.data.images).toBeDefined();
  });

  it("不存在的 ID 应返回 404", async () => {
    const res = await request.get("/v2/anime/get").query({ id: 9999 });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(404);
  });

  it("非数字 ID 应返回 400", async () => {
    const res = await request.get("/v2/anime/get").query({ id: "abc" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(400);
  });

  it("已删除的番剧应返回 404", async () => {
    const res = await request.get("/v2/anime/get").query({ id: 4 });
    expect(res.status).toBe(404);
  });

  it("full=true 应返回完整数据", async () => {
    const res = await request.get("/v2/anime/get").query({ id: 1, full: true });
    expect(res.status).toBe(200);
    expect(res.body.data.type).toBeDefined();
    expect(res.body.data.images).toBeDefined();
  });
});

describe("POST /v2/anime/get (batch)", () => {
  it("批量查询应返回数组", async () => {
    const res = await request
      .post("/v2/anime/get")
      .send({ ids: [1, 2, 3] });
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toHaveLength(3);
  });

  it("ids 超过 80 个应返回 400", async () => {
    const res = await request
      .post("/v2/anime/get")
      .send({ ids: Array.from({ length: 80 }, (_, i) => i) });
    expect(res.status).toBe(400);
  });

  it("ids 非数组应返回 400", async () => {
    const res = await request
      .post("/v2/anime/get")
      .send({ ids: "not_array" });
    expect(res.status).toBe(400);
  });
});

describe("GET /v2/anime/bangumi/get", () => {
  it("存在 bgmid 应返回动漫数据", async () => {
    const res = await request.get("/v2/anime/bangumi/get").query({ bgmid: 123456 });
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it("不存在的 bgmid 应返回空数组", async () => {
    const res = await request.get("/v2/anime/bangumi/get").query({ bgmid: 999999 });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it("非法 bgmid 应返回 400", async () => {
    const res = await request.get("/v2/anime/bangumi/get").query({ bgmid: 0 });
    expect(res.status).toBe(400);
  });
});

describe("GET /v2/anime/recent-update/get", () => {
  it("应返回最近更新列表", async () => {
    const res = await request.get("/v2/anime/recent-update/get");
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it("应支持 skip/take 参数", async () => {
    const res = await request
      .get("/v2/anime/recent-update/get")
      .query({ skip: 0, take: 5 });
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeLessThanOrEqual(5);
  });

  it("负数 skip 应返回 400", async () => {
    const res = await request
      .get("/v2/anime/recent-update/get")
      .query({ skip: -1 });
    expect(res.status).toBe(400);
  });

  it("合集子目录内的 12 集正片通过接口返回完整集号并可去重", async () => {
    const index = "2026年/4月春/日本三国 623851";
    const folder =
      "[亿次研同好会&三明治摆烂组] 日本三国 [01-12 修正合集][简日内嵌][WebRip H264 8bit 1080P AAC]";
    const nameOf = (episode: number) =>
      `[Billion Meta Lab&smzase] Nippon Sangoku - S01E${String(episode).padStart(2, "0")} - [CHS_JPN][WebRip H264 8bit 1080P AAC].mp4`;
    const otherName =
      "[Other Group] Nippon Sangoku - S01E05 - [CHS][1080P].mp4";
    const [year, type, name] = index.split("/");
    const paths: string[] = [];
    const now = new Date();

    await db.delete(anime).where(eq(anime.name, name));
    await db.insert(anime).values({
      year,
      type,
      name,
      title: "日本三国",
      bgmid: null,
      episode_start: 1,
    });
    try {
      const rows = [];
      for (let episode = 1; episode <= 12; episode++) {
        const fileName = nameOf(episode);
        const path = `/${index}/${folder}/${fileName}`;
        paths.push(path);
        rows.push({
          driveId: "1A",
          path,
          name: fileName,
          size: 1024,
          type: "file",
          deleted: 0,
          firstSeenAt: new Date(now.getTime() - (13 - episode) * 1000),
        });
      }
      const otherPath = `/${index}/[三明治摆烂组×亿次研同好会] 日本三国 [01-12 修正合集]/${otherName}`;
      paths.push(otherPath);
      rows.push({
        driveId: "1A",
        path: otherPath,
        name: otherName,
        size: 1024,
        type: "file",
        deleted: 0,
        firstSeenAt: now,
      });
      await db.insert(fileIndex).values(rows);
      invalidateRecentUpdateCache();

      const mergedRes = await request
        .get("/v2/anime/recent-update/get")
        .query({ take: 30, ignoreDuplicate: "true" });
      expect(mergedRes.status).toBe(200);
      const merged = (mergedRes.body.data as Array<Record<string, any>>).filter(
        (item) => item.index === index,
      );
      expect(merged).toHaveLength(12);
      const episodes = merged
        .map((item) => item.parseResult.episode)
        .sort((a: string, b: string) => Number(a) - Number(b));
      expect(episodes).toEqual(
        Array.from({ length: 12 }, (_, i) => String(i + 1)),
      );
      for (const item of merged) {
        expect(item.parseResult.animeTitle).toBe("Nippon Sangoku");
        expect(item.parseResult.groups.length).toBeGreaterThanOrEqual(2);
      }
      const episode5 = merged.find(
        (item) => item.parseResult.episode === "5",
      );
      expect(
        episode5.parseResult.groups.some(
          (group: { raw?: string; result?: string }) =>
            group.raw === "Other Group" || group.result === "Other Group",
        ),
      ).toBe(true);

      invalidateRecentUpdateCache();
      const separateRes = await request
        .get("/v2/anime/recent-update/get")
        .query({ take: 30, ignoreDuplicate: "false" });
      expect(separateRes.status).toBe(200);
      const separate = (
        separateRes.body.data as Array<Record<string, any>>
      ).filter((item) => item.index === index);
      expect(separate).toHaveLength(13);
    } finally {
      invalidateRecentUpdateCache();
      if (paths.length > 0) {
        await db.delete(fileIndex).where(inArray(fileIndex.path, paths));
      }
      await db.delete(anime).where(eq(anime.name, name));
    }
  });
});
