# 初始化教程

## 1. 环境要求

- Node.js >= 20（`nodemailer` 10 要求 Node 20+）
- pnpm
- MariaDB >= 10.10.1（需要支持 `utf8mb4_uca1400_as_ci` collation）

## 2. 克隆 & 安装依赖

```bash
git clone <仓库地址>
cd LavaAnimeLibServerV2
pnpm install
```

## 3. 配置

复制环境变量模板（路径相对于仓库根目录）：

```bash
cp apps/server/.env.example apps/server/.env
```

编辑 `apps/server/.env`，至少填写 MariaDB 连接和 Bangumi 地址：

```dotenv
MYSQL_URL=mysql://root:your_pwd@localhost:3306/lavaanime
BANGUMI_API_HOST=https://api.bgm.tv
BANGUMI_IMAGE_HOST=https://lain.bgm.tv
```

与部署相关的可选变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8090` | 服务监听端口 |
| `CORS_ALLOWED_ORIGINS` | 不设置（允许任何来源） | 逗号分隔的完整 Origin，例如 `https://lavaanime.example.com`；设置后仅名单内来源会收到 CORS 放行头 |
| `BOOTSTRAP_ADMIN_EMAIL` | `admin@lavaanime.local` | 首次启动创建的默认管理员邮箱 |
| `BOOTSTRAP_ADMIN_NAME` | `admin` | 默认管理员用户名 |
| `BOOTSTRAP_ADMIN_PASSWORD` | 不设置 | 默认管理员初始密码；不设置时随机生成强口令，并且只在创建账号的那次启动日志中打印一次 |

默认管理员只在 `user` 表为空时创建一次。请保存首次启动日志里的随机密码，并在登录后立即修改。

> `drive`（AList 存储）已改为在后台「存储节点」中配置；Bangumi 缓存参数在后台设置页配置。

## 4. 启动 & 验证自动建表

### 纯后端开发模式

```bash
pnpm dev
```

### 生产模式（单端口：后端 API + 前端静态文件）

先构建全部包：

```bash
pnpm build:prod
```

再启动：

```bash
pnpm start
```

`pnpm start` 实际运行的是编译产物 `apps/server/dist/main.js`。启动后如果检测到前端已构建（`apps/web/.output/public/`），Express 会自动托管前端静态文件，实现前后端同端口（默认 `:8090`，可用 `PORT` 修改）服务。

启动后，程序会自动执行以下操作：
1. **创建数据库** `CREATE DATABASE IF NOT EXISTS lavaanime`
2. **设置数据库默认字符集和排序规则** `utf8mb4` / `utf8mb4_uca1400_as_ci`
3. **执行 Drizzle ORM 迁移**（读取 `drizzle/` 目录下的迁移文件，自动创建 10 张表）
4. **连接健康检查**

看到以下日志表示成功：

```
数据库迁移完成
成功连接到数据库
服务器已在 :::8090 上启动.
```

进入 MariaDB 验证：

```bash
mysql -u root -p lavaanime -e "SHOW TABLES;"
```

应输出 10 张表：

```
anime
bangumi_subjects
bangumi_subject_aliases
bangumi_subject_tags
bangumi_subject_meta_tags
bangumi_subject_rating_counts
bangumi_subject_infobox
bangumi_episodes
bangumi_subject_relations
bangumi_characters
bangumi_persons
bangumi_person_careers
bangumi_subject_characters
bangumi_character_persons
bangumi_subject_character_actors
follow
invite_code
settings
token
user
view_history
views
upload_message             # 已停用，仅保留历史数据
```

## 5. 遇到问题？

| 现象 | 原因 | 解决 |
|---|---|---|
| `Access denied` | 用户名或密码错误 | 检查 `.env` 中的 `MYSQL_URL` |
| 数据库迁移失败 | 用户没有 CREATE DATABASE 权限 | `GRANT ALL ON *.* TO 'your_user'@'localhost';` |
| `Unknown collation: 'utf8mb4_uca1400_as_ci'` | MariaDB 版本过旧，或正在连接 MySQL | 使用支持 UCA 14.0 collation 的 MariaDB 版本 |

## 6. 数据库迁移

修改 `common/database/schema/` 下的表定义后，需要生成新的迁移文件：

```bash
pnpm db:generate
```

生成后可通过以下方式执行迁移：
- 重启应用（启动时自动执行迁移）
- 手动执行：`pnpm db:migrate`

### 6.1 首次上线：给「最近更新」铺底

`file_index.first_seen_at` 只在新行插入时记录；存量行的历史时间用一次性脚本从 `modified` 铺底。迁移本身只加可空列和索引，不改写数据。

```bash
# 1. 先 dry-run：检查是否有单节点单日大量文件共用一个修改时间的尖峰
pnpm --filter @lavaanime/server seed:first-seen -- --dry-run

# 2. 确认后执行；若尖峰经人工确认无误，可加 --force
pnpm --filter @lavaanime/server seed:first-seen -- --apply
```

脚本应在本地/测试库或经批准的维护窗口执行，不要直接连生产库试跑。铺底后首页「最近更新」会开始显示最近 30 天内修改过的视频文件，之后由现有扫盘和按需刷新维护。旧的 `POST /v2/report/upload-message` 接口已删除；`upload_message` 表仅保留历史数据，不再被读写。

也可以直接推送 schema 到数据库（跳过生成迁移文件）：

```bash
pnpm db:push
```

## 7. 同步任务

需要刷新 AList 番剧列表，并补齐 Bangumi cache 行时运行：

```bash
pnpm sync
```

## 8. 邮件服务（SMTP）

邮箱验证码登录、找回密码、邮箱验证与换绑都依赖 SMTP。配置在后台「站点设置 → 邮件服务」中完成，保存后立即生效，不需要改 `.env` 或重启服务。

常用参数：

| 服务商 | 主机 | 端口 | 加密方式 |
| --- | --- | --- | --- |
| 阿里云邮件推送 | `smtpdm.aliyun.com` | `465` | SSL / TLS |
| 腾讯企业邮 | `smtp.exmail.qq.com` | `465` | SSL / TLS |
| 自建 Postfix（STARTTLS） | 你的域名 | `587` | STARTTLS |

填写步骤：

1. 用管理员账号登录，进入「邮件服务」。
2. 填 SMTP 主机、端口、加密方式、用户名（通常是完整发信地址）与密码（部分服务商叫「授权码」）。
3. 填发件人地址与发件人名称，回复地址可留空。
4. 点「发送测试邮件」，确认收件箱能收到，再打开「启用邮件服务」并保存。
5. 回到登录页，确认出现「邮箱验证码」页签与「忘记密码？」入口。

注意事项：

- 阿里云等云厂商要求发信域名完成 SPF / DKIM 配置，否则测试邮件可能进垃圾箱。
- 密码只保存在服务端 `settings.mail_smtp`，任何接口都不会回传明文；设置页留空表示不修改，点「清除」并保存才会清空。
- 本地联调可以用 [Mailpit](https://github.com/axllent/mailpit) 捕获邮件，不必使用真实邮箱：

  ```bash
  docker run -d --rm --name lava-mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit
  ```

  后台填 `127.0.0.1` / `1025` / 不加密，用户名密码留空，发件人填 `no-reply@local.test`；打开 `http://localhost:8025` 查看收到的验证码邮件。

- 迁移 `0018` 已为 `user.email` 与 `user.name` 建立数据库唯一约束（`uq_user_email` / `uq_user_name`），并发注册或改名撞唯一键时会转成业务 4xx。若升级前的历史库尚未去重，请先跑一次只读盘点，确认没有重复邮箱后再执行迁移：

  ```bash
  pnpm --filter @lavaanime/server check:duplicate-emails
  ```

## 9. Docker Compose 开发调试

开发调试可以用 Docker Compose 只启动 MariaDB，并在宿主机裸机运行 Node.js 服务：

```bash
docker compose -f compose.dev.yml up
pnpm dev
```

服务地址（默认端口，可用 `PORT` 修改）：

```text
http://localhost:8090
```

将 `apps/server/.env` 里的 `MYSQL_URL` 改为：

```dotenv
MYSQL_URL=mysql://LavaAnime:password@localhost:3306/lavaanime
```

该 Compose 只负责 MariaDB，不运行 app。停止数据库服务：

```bash
docker compose -f compose.dev.yml down
```

如需同时删除开发数据库 volume：

```bash
docker compose -f compose.dev.yml down -v
```
