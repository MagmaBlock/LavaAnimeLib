import { afterAll, beforeAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { sql } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { updateUserData } from "../../services/v2/user/profile.js";
import { invalidateRecentUpdateCache } from "../../services/v2/anime/recent-update.js";

const request = supertest(app);
const TS = Date.now();
const INDEX = "2026年/1月冬/测试番剧A 123456";
const FILE_PATH = `/${INDEX}/[Sakurato] 测试番剧A - 09.mkv`;

let adminToken: string;
let fileIndexID: number;

beforeAll(async () => {
  await db.execute(sql.raw("UPDATE drives SET enabled = 1, library_sync = 1 WHERE id = '1A'"));
  await db.execute(sql.raw("DELETE FROM file_index WHERE drive_id = '1A'"));
  await db.execute(sql.raw("DELETE FROM upload_message WHERE id = 900100"));
  await db.execute(sql.raw("DELETE FROM settings WHERE `key` = 'recent_update_source'"));

  const inserted = await db.execute(sql`
    INSERT INTO file_index (drive_id, path, name, size, type, deleted, first_seen_at)
    VALUES ('1A', ${FILE_PATH}, '[Sakurato] 测试番剧A - 09.mkv', 1000, 'file', 0, NOW())
  `);
  const result = inserted[0] as unknown as { insertId?: number };
  fileIndexID = Number(result.insertId ?? 0);

  await db.execute(sql`
    INSERT INTO upload_message (id, \`index\`, animeID, bangumiID, fileName, uploadTime)
    VALUES (900100, ${INDEX}, 1, 123456, '[Sakurato] 测试番剧A - 99.mkv', NOW())
  `);

  const code = `RECENT_ADMIN_${TS}`;
  await db.insert(inviteCode).values({
    code,
    code_creator: 1,
    expiration_time: null,
  });
  await request.post("/v2/user/register").send({
    email: `recent_admin_${TS}@t.com`,
    password: "RecentAdmin11",
    name: `recent_admin_${TS}`,
    inviteCode: code,
  });
  const login = await request.post("/v2/user/login").send({
    account: `recent_admin_${TS}@t.com`,
    password: "RecentAdmin11",
  });
  adminToken = login.body.data.token.value;
  await updateUserData(
    { permission: { admin: true } },
    login.body.data.user.id,
  );

  invalidateRecentUpdateCache();
});

afterAll(async () => {
  await db.execute(sql.raw("DELETE FROM file_index WHERE drive_id = '1A'"));
  await db.execute(sql.raw("DELETE FROM upload_message WHERE id = 900100"));
  await db.execute(sql.raw("DELETE FROM settings WHERE `key` = 'recent_update_source'"));
  invalidateRecentUpdateCache();
});

describe("GET /v2/anime/recent-update/get 数据源切换", () => {
  it("管理员保存开关后缓存立即失效，并切回旧来源", async () => {
    const fromIndex = await request.get("/v2/anime/recent-update/get");
    expect(fromIndex.status).toBe(200);
    expect(fromIndex.body.data.some((item: { id: number }) => item.id === fileIndexID)).toBe(true);

    const setLegacy = await request
      .post("/v2/site/setting/set")
      .set("Authorization", adminToken)
      .send({ key: "recent_update_source", value: "upload_message" });
    expect(setLegacy.status).toBe(200);

    const publicRead = await request
      .get("/v2/site/setting/get")
      .query({ key: "recent_update_source" });
    expect(publicRead.status).toBe(404);

    const adminRead = await request
      .get("/v2/admin/site-setting/get")
      .query({ key: "recent_update_source" })
      .set("Authorization", adminToken);
    expect(adminRead.status).toBe(200);
    expect(adminRead.body.data).toBe("upload_message");

    const legacy = await request.get("/v2/anime/recent-update/get");
    expect(legacy.status).toBe(200);
    expect(
      legacy.body.data.some(
        (item: { fileName: string | null }) =>
          item.fileName === "[Sakurato] 测试番剧A - 99.mkv",
      ),
    ).toBe(true);

    const setIndex = await request
      .post("/v2/site/setting/set")
      .set("Authorization", adminToken)
      .send({ key: "recent_update_source", value: "file_index" });
    expect(setIndex.status).toBe(200);

    const back = await request.get("/v2/anime/recent-update/get");
    expect(back.status).toBe(200);
    expect(back.body.data.some((item: { id: number }) => item.id === fileIndexID)).toBe(true);
    expect(
      back.body.data.some(
        (item: { fileName: string | null }) =>
          item.fileName === "[Sakurato] 测试番剧A - 99.mkv",
      ),
    ).toBe(false);
  });
});
