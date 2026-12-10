import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { asc, eq } from "drizzle-orm";
import type {
  BangumiSubject,
  BangumiSubjectRelation,
  BangumiTag,
} from "@lavaanime/shared";
import { db } from "../../common/database/connection.js";
import { subjects } from "../../common/database/schema/bangumi-subjects.js";
import { subjectTags } from "../../common/database/schema/bangumi-subject-tags.js";
import { subjectRelations } from "../../common/database/schema/bangumi-subject-relations.js";
import { syncRelations, syncSubject } from "../../services/v2/bangumi/sync.js";

const TEST_BGMID = 998877;

function makeSubject(tags: BangumiTag[]): BangumiSubject {
  return {
    id: TEST_BGMID,
    type: 2,
    name: "标签重复测试",
    name_cn: "标签重复测试",
    summary: "",
    nsfw: false,
    locked: false,
    platform: "TV",
    meta_tags: [],
    volumes: 0,
    eps: 12,
    series: false,
    total_episodes: 12,
    rating: {
      rank: 0,
      total: 0,
      score: 0,
      count: {
        "1": 0,
        "2": 0,
        "3": 0,
        "4": 0,
        "5": 0,
        "6": 0,
        "7": 0,
        "8": 0,
        "9": 0,
        "10": 0,
      },
    },
    images: { large: "", common: "", medium: "", small: "", grid: "" },
    collection: { wish: 0, collect: 0, doing: 0, on_hold: 0, dropped: 0 },
    tags,
    infobox: [],
  };
}

async function cleanup() {
  await db.delete(subjects).where(eq(subjects.bgmid, TEST_BGMID));
}

async function getSubjectId(): Promise<number> {
  const [row] = await db
    .select({ id: subjects.id })
    .from(subjects)
    .where(eq(subjects.bgmid, TEST_BGMID))
    .limit(1);
  return row.id;
}

async function getTags(): Promise<Array<{ name: string; count: number }>> {
  const subjectId = await getSubjectId();
  return db
    .select({ name: subjectTags.name, count: subjectTags.count })
    .from(subjectTags)
    .where(eq(subjectTags.subject_id, subjectId))
    .orderBy(asc(subjectTags.name));
}

beforeEach(cleanup);
afterAll(cleanup);

describe("syncSubject 标签同步", () => {
  it("同一批标签在数据库排序规则下重复时不应报重复键错误", async () => {
    // utf8mb4_uca1400_as_ci 大小写不敏感，"LoveLive!" 与 "LOVELIVE!" 冲突
    await syncSubject(
      makeSubject([
        { name: "LoveLive!", count: 10 },
        { name: "LOVELIVE!", count: 20 },
        { name: "386-LoveLive!", count: 5 },
      ])
    );

    expect(await getTags()).toEqual([
      { name: "386-LoveLive!", count: 5 },
      { name: "LoveLive!", count: 20 },
    ]);
  });

  it("重新同步时应替换旧标签而不是残留", async () => {
    await syncSubject(
      makeSubject([
        { name: "旧标签", count: 3 },
        { name: "保留标签", count: 7 },
      ])
    );
    await syncSubject(makeSubject([{ name: "保留标签", count: 8 }]));

    expect(await getTags()).toEqual([{ name: "保留标签", count: 8 }]);
  });
});

describe("syncRelations 关系同步", () => {
  it("同一批关系重复时不应报重复键错误", async () => {
    await syncSubject(makeSubject([]));

    const relations: BangumiSubjectRelation[] = [
      { id: 100, type: 2, name: "前传", name_cn: "前传", relation: "前传" },
      { id: 100, type: 2, name: "续作", name_cn: "续作", relation: "续作" },
    ];
    await syncRelations(TEST_BGMID, relations);

    const subjectId = await getSubjectId();
    const rows = await db
      .select({ related_bgmid: subjectRelations.related_bgmid, relation_type: subjectRelations.relation_type })
      .from(subjectRelations)
      .where(eq(subjectRelations.subject_id, subjectId));

    expect(rows).toEqual([{ related_bgmid: 100, relation_type: "续作" }]);
  });
});
