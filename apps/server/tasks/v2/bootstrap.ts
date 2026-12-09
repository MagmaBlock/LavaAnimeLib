import { randomBytes } from "node:crypto";
import { count, sql } from "drizzle-orm";
import { db } from "../../common/database/connection.js";
import config from "../../common/env.js";
import { user } from "../../common/database/schema/user.js";
import { log } from "../../common/tools/logger.js";
import { getFormattedPassword } from "../../services/v2/user/password.js";

export interface BootstrapResult {
  bootstrapped: boolean;
  email: string;
  name: string;
}

function generatePassword(): string {
  return `Lava-${randomBytes(18).toString("base64url")}`;
}

export async function bootstrapFirstAdmin(): Promise<BootstrapResult> {
  const [row] = await db.select({ c: count() }).from(user);
  const total = Number(row?.c ?? 0);
  if (total > 0) {
    return { bootstrapped: false, email: "", name: "" };
  }

  const { email, name, password: configuredPassword } = config.bootstrapAdmin;
  const password = configuredPassword ?? generatePassword();
  const passwordHash = getFormattedPassword(password);
  const adminData = JSON.stringify({ permission: { admin: true } });
  await db.execute(
    sql`INSERT INTO \`user\` (email, name, password, data) VALUES (${email}, ${name}, ${passwordHash}, ${adminData})`
  );

  if (configuredPassword) {
    log.warn(
      { email, name },
      `首次启动：已创建默认管理员 | 账号: ${email} | 用户名: ${name} | 初始密码来自 BOOTSTRAP_ADMIN_PASSWORD | 请登录后立即修改密码！`
    );
  } else {
    log.warn(
      { email, name },
      `首次启动：已创建默认管理员 | 账号: ${email} | 用户名: ${name} | 随机初始密码: ${password} | 此密码只在本次创建时打印，请立即保存并登录后修改！`
    );
  }

  return { bootstrapped: true, email, name };
}

export default bootstrapFirstAdmin;
