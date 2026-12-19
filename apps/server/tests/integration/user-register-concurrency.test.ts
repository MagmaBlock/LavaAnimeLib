import { describe, it, expect, beforeAll, afterAll } from "vitest";
import supertest from "supertest";
import type { Server } from "node:http";
import { eq, sql } from "drizzle-orm";
import app from "../../app.js";
import { db } from "../../common/database/connection.js";
import { inviteCode } from "../../common/database/schema/invite-code.js";
import { user as userTable } from "../../common/database/schema/user.js";
import { getFormattedPassword } from "../../services/v2/user/password.js";
import { insertTestUser } from "../helpers/user.js";

let server: Server;
let request: ReturnType<typeof supertest>;
const TS = Date.now();
const RUN = TS.toString(36);
let seq = 0;

function nextKey(prefix: string): string {
  seq += 1;
  return `${prefix}_${RUN}${seq.toString(36)}`;
}

function nextCode(prefix: string): string {
  seq += 1;
  return `${prefix}_${TS}_${seq}`.toUpperCase();
}

async function insertUsableCode(code: string): Promise<void> {
  await db.insert(inviteCode).values({
    code,
    code_creator: 1,
    create_time: new Date(),
    expiration_time: null,
  });
}

async function getCodeState(code: string) {
  const [row] = await db
    .select({ code_user: inviteCode.code_user, use_time: inviteCode.use_time })
    .from(inviteCode)
    .where(eq(inviteCode.code, code));
  return row;
}

function postRegister(body: {
  email: string;
  name: string;
  inviteCode: string;
}) {
  return request.post("/v2/user/register").send({
    password: "TestPass123",
    ...body,
  });
}

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  request = supertest(server);
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe("user 表唯一约束迁移", () => {
  it("SHOW INDEX 应包含 email 与 name 的 UNIQUE 索引，且旧普通索引已移除", async () => {
    const [rawRows] = await db.execute(sql`SHOW INDEX FROM \`user\``);
    const rows = rawRows as unknown as Array<Record<string, unknown>>;
    const indexes = rows.map((row) => ({
      keyName: String(row.Key_name ?? row.key_name),
      columnName: String(row.Column_name ?? row.column_name),
      nonUnique: Number(row.Non_unique ?? row.non_unique),
    }));

    expect(indexes).toContainEqual({
      keyName: "uq_user_email",
      columnName: "email",
      nonUnique: 0,
    });
    expect(indexes).toContainEqual({
      keyName: "uq_user_name",
      columnName: "name",
      nonUnique: 0,
    });
    expect(indexes.some((item) => item.keyName === "idx_user_email")).toBe(false);
  });
});

describe("并发重复提交 POST /v2/user/register", () => {
  it("同一邮箱 + 不同邀请码：只建 1 个用户，其余 4xx，未用邀请码不被误消耗", async () => {
    const email = `${nextKey("rediff")}@t.com`;
    const codes = Array.from({ length: 4 }, () => nextCode("CE_DIFF"));
    for (const code of codes) await insertUsableCode(code);

    const responses = await Promise.all(
      codes.map((code) =>
        postRegister({
          email,
          name: nextKey("rndiff"),
          inviteCode: code,
        }),
      ),
    );

    const successResponses = responses.filter((res) => res.status === 200);
    const failureResponses = responses.filter((res) => res.status !== 200);
    expect(successResponses).toHaveLength(1);
    expect(failureResponses).toHaveLength(codes.length - 1);
    for (const res of failureResponses) {
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(400);
      expect(res.body.message).toContain("邮箱");
    }

    const users = await db.select().from(userTable).where(eq(userTable.email, email));
    expect(users).toHaveLength(1);
    const winnerID = users[0].id;

    const states = await Promise.all(codes.map((code) => getCodeState(code)));
    const usedStates = states.filter((state) => state.code_user !== null);
    expect(usedStates).toHaveLength(1);
    expect(usedStates[0].code_user).toBe(winnerID);
    expect(usedStates[0].use_time).toBeTruthy();
    for (const state of states) {
      if (state.code_user === null) {
        expect(state.use_time).toBeNull();
      }
    }
  });

  it("同一邮箱 + 同一邀请码：只建 1 个用户，其余 4xx，邀请码归属唯一成功用户", async () => {
    const email = `${nextKey("resame")}@t.com`;
    const code = nextCode("CE_SAME");
    await insertUsableCode(code);

    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        postRegister({
          email,
          name: nextKey("rnsame"),
          inviteCode: code,
        }),
      ),
    );

    expect(responses.filter((res) => res.status === 200)).toHaveLength(1);
    for (const res of responses.filter((item) => item.status !== 200)) {
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(400);
    }

    const users = await db.select().from(userTable).where(eq(userTable.email, email));
    expect(users).toHaveLength(1);

    const state = await getCodeState(code);
    expect(state.code_user).toBe(users[0].id);
    expect(state.use_time).toBeTruthy();
  });

  it("同一昵称 + 不同邮箱 + 不同邀请码：只建 1 个用户，其余 4xx，未用邀请码不被误消耗", async () => {
    const name = nextKey("rndup");
    const codes = Array.from({ length: 4 }, () => nextCode("CN_DIFF"));
    for (const code of codes) await insertUsableCode(code);

    const responses = await Promise.all(
      codes.map((code) =>
        postRegister({
          email: `${nextKey("rnmail")}@t.com`,
          name,
          inviteCode: code,
        }),
      ),
    );

    expect(responses.filter((res) => res.status === 200)).toHaveLength(1);
    for (const res of responses.filter((item) => item.status !== 200)) {
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(400);
      expect(res.body.message).toContain("昵称");
    }

    const users = await db.select().from(userTable).where(eq(userTable.name, name));
    expect(users).toHaveLength(1);
    const winnerID = users[0].id;

    const states = await Promise.all(codes.map((code) => getCodeState(code)));
    const usedStates = states.filter((state) => state.code_user !== null);
    expect(usedStates).toHaveLength(1);
    expect(usedStates[0].code_user).toBe(winnerID);
    expect(usedStates[0].use_time).toBeTruthy();
    for (const state of states) {
      if (state.code_user === null) {
        expect(state.use_time).toBeNull();
      }
    }
  });

  it("同一昵称 + 不同邮箱 + 同一邀请码：只建 1 个用户，其余 4xx，邀请码归属唯一成功用户", async () => {
    const name = nextKey("rnsame2");
    const code = nextCode("CN_SAME");
    await insertUsableCode(code);

    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        postRegister({
          email: `${nextKey("rnsmail")}@t.com`,
          name,
          inviteCode: code,
        }),
      ),
    );

    expect(responses.filter((res) => res.status === 200)).toHaveLength(1);
    for (const res of responses.filter((item) => item.status !== 200)) {
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(400);
    }

    const users = await db.select().from(userTable).where(eq(userTable.name, name));
    expect(users).toHaveLength(1);

    const state = await getCodeState(code);
    expect(state.code_user).toBe(users[0].id);
    expect(state.use_time).toBeTruthy();
  });
});

describe("并发修改昵称 POST /v2/user/info/name", () => {
  it("两个账号并发改成同一昵称：只成功一个，另一个返回 400 而非 500", async () => {
    const password = "TestPass123";
    const hash = getFormattedPassword(password);
    const users = await Promise.all([
      insertTestUser(`${nextKey("rename_a")}@t.com`, hash, nextKey("rename_a")),
      insertTestUser(`${nextKey("rename_b")}@t.com`, hash, nextKey("rename_b")),
    ]);
    const tokens: string[] = [];
    for (const id of users) {
      const [row] = await db
        .select({ name: userTable.name })
        .from(userTable)
        .where(eq(userTable.id, id));
      const login = await request
        .post("/v2/user/login")
        .send({ account: row.name, password });
      expect(login.status).toBe(200);
      tokens.push(login.body.data.token.value);
    }

    const targetName = nextKey("rename_target");
    const responses = await Promise.all(
      tokens.map((token) =>
        request
          .post("/v2/user/info/name")
          .set("Authorization", token)
          .send({ name: targetName }),
      ),
    );

    expect(responses.filter((res) => res.status === 200)).toHaveLength(1);
    const failures = responses.filter((res) => res.status !== 200);
    expect(failures).toHaveLength(1);
    expect(failures[0].status).toBe(400);
    expect(failures[0].body.message).toContain("昵称");

    const owners = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.name, targetName));
    expect(owners).toHaveLength(1);
  });
});
