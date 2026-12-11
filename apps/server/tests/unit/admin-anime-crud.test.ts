import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import { anime } from "../../common/database/schema/anime.js";
import { adminAuditLog } from "../../common/database/schema/admin-audit-log.js";
import {
  AnimeConflictError,
  createAnime,
  getAnimeAdmin,
  restoreAnimeBatch,
  setAnimeDeleted,
  setAnimeEpisodeStart,
  updateAnime,
} from "../../services/v2/admin/anime.js";
import { listAdminAudit } from "../../services/v2/admin/audit.js";

const YEAR = "2095年";
const OPERATOR = 777;

async function cleanup() {
  await db.execute(sql.raw(`DELETE FROM anime WHERE year = '${YEAR}'`));
  await db.delete(adminAuditLog).where(eq(adminAuditLog.operator_id, OPERATOR));
}

beforeEach(cleanup);
afterEach(cleanup);

describe("createAnime", () => {
  it("同 year/type/name 幂等返回既有条目", async () => {
    const first = await createAnime(
      {
        year: YEAR,
        type: "1月冬",
        name: "幂等番剧 995001",
        bgmid: "995001",
      },
      OPERATOR,
    );
    expect(first.created).toBe(true);
    expect(first.row.name).toBe("幂等番剧 995001");
    expect(first.row.title).toBe("幂等番剧");

    const second = await createAnime(
      {
        year: "2095",
        type: "1月冬",
        name: "幂等番剧  995001",
        bgmid: "995001",
      },
      OPERATOR,
    );
    expect(second.created).toBe(false);
    expect(second.row.id).toBe(first.row.id);
  });

  it("同 bgmid 已存在于不同 key 时抛冲突", async () => {
    await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "原番剧 995002",
      bgmid: "995002",
    });
    await expect(
      createAnime({
        year: YEAR,
        type: "1月冬",
        name: "改名番剧 995002",
        bgmid: "995002",
      }),
    ).rejects.toBeInstanceOf(AnimeConflictError);
  });

  it("episode_start 写入时自动置 manual=1", async () => {
    const result = await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "手动集数 995003",
      bgmid: "995003",
      episode_start: 7,
    });
    expect(result.row.episode_start).toBe(7);
    expect(result.row.episode_start_manual).toBe(1);
  });

  it("未传 title 时从目录名派生 title/nsfw", async () => {
    const result = await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "自动标题 [NSFW] 995004",
      bgmid: "995004",
    });
    expect(result.row.title).toBe("自动标题");
    expect(result.row.nsfw).toBe(1);
  });
});

describe("软删除 / 恢复 / 批量恢复", () => {
  async function make(name: string, bgmid: string) {
    return (
      await createAnime({
        year: YEAR,
        type: "1月冬",
        name,
        bgmid,
      })
    ).row;
  }

  it("单条删除与恢复幂等，并写审计", async () => {
    const row = await make("删除测试 995010", "995010");
    const deleted = await setAnimeDeleted(row.id, 1, OPERATOR);
    expect(deleted.deleted).toBe(1);
    const deletedAgain = await setAnimeDeleted(row.id, 1, OPERATOR);
    expect(deletedAgain.deleted).toBe(1);
    const restored = await setAnimeDeleted(row.id, 0, OPERATOR);
    expect(restored.deleted).toBe(0);

    const audits = await listAdminAudit({
      page: 1,
      pageSize: 100,
      targetType: "anime",
    });
    expect(
      audits.list.some((item) => item.target_id === row.id && item.action === "delete"),
    ).toBe(true);
    expect(
      audits.list.some((item) => item.target_id === row.id && item.action === "restore"),
    ).toBe(true);
  });

  it("批量恢复只处理勾选的已删除行，并报告不存在/无需恢复", async () => {
    const first = await make("批量一 995011", "995011");
    const second = await make("批量二 995012", "995012");
    await make("批量三 995013", "995013");
    await setAnimeDeleted(first.id, 1);
    await setAnimeDeleted(second.id, 1);

    const result = await restoreAnimeBatch(
      [first.id, second.id, 999999],
      OPERATOR,
    );
    expect(result.restored.map((row) => row.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    expect(result.missing).toEqual([999999]);
    expect(result.unchanged).toEqual([]);
  });

  it("update 仍可切换 deleted，兼容旧入口", async () => {
    const row = await make("兼容删除 995014", "995014");
    const updated = await updateAnime(row.id, { deleted: 1 });
    expect(updated.deleted).toBe(1);
    const restored = await updateAnime(row.id, { deleted: 0 });
    expect(restored.deleted).toBe(0);
  });
});

describe("update 校验", () => {
  it("改成已存在的 year/type/name 应抛冲突", async () => {
    const first = await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "冲突一 995040",
      bgmid: "995040",
    });
    await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "冲突二 995041",
      bgmid: "995041",
    });
    await expect(
      updateAnime(first.row.id, { name: "冲突二 995041", bgmid: "995041" }),
    ).rejects.toBeInstanceOf(AnimeConflictError);
  });

  it("name 末尾 bgmid 与 bgmid 字段不一致应拒绝", async () => {
    const row = await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "校验 995042",
      bgmid: "995042",
    });
    await expect(
      updateAnime(row.row.id, { name: "改名 995043" }),
    ).rejects.toThrow(/不一致/);
  });
});

describe("编辑与 episode-start 审计", () => {
  it("update 与 episode-start 应各写一条审计", async () => {
    const created = await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "审计番剧 995030",
      bgmid: "995030",
    });
    await updateAnime(created.row.id, { views: 12 }, OPERATOR);
    await setAnimeEpisodeStart(created.row.id, true, 9, OPERATOR);

    const audits = await listAdminAudit({
      page: 1,
      pageSize: 100,
      targetType: "anime",
    });
    expect(
      audits.list.some(
        (item) =>
          item.action === "update" &&
          item.target_id === created.row.id &&
          item.operator_id === OPERATOR,
      ),
    ).toBe(true);
    expect(
      audits.list.some(
        (item) =>
          item.action === "episode_start" &&
          item.target_id === created.row.id &&
          item.operator_id === OPERATOR,
      ),
    ).toBe(true);
  });
});

describe("getAnimeAdmin", () => {
  it("创建后可回读完整字段", async () => {
    const created = await createAnime({
      year: YEAR,
      type: "1月冬",
      name: "回读 995020",
      bgmid: "995020",
      poster: "https://example.com/p.jpg",
    });
    const row = await getAnimeAdmin(created.row.id);
    expect(row?.poster).toBe("https://example.com/p.jpg");
    expect(row?.deleted).toBe(0);
  });
});
