# LavaAnimeLib Server V2 — Agent 指南

## 项目概览

熔岩番剧库 Monorepo，基于 pnpm Workspace。包含 Express 后端、Nuxt 前端和共享类型包。

## 技术栈

- **Runtime**: Node.js 18+
- **Frontend**: Nuxt 3 + Vue 3 + TailwindCSS
- **Backend**: Express 4 + TypeScript (ES2022, NodeNext)
- **Database**: MariaDB (via mysql2 + Drizzle ORM)
- **Validation**: Zod
- **Package Manager**: pnpm 10+ (Workspace Monorepo)
- **Dev Runner**: tsx watch (server), Vite (web)

## Monorepo 目录结构

```
.
├── package.json                # 根：workspace 脚本
├── pnpm-workspace.yaml         # packages/* + apps/*
├── compose.dev.yml              # 开发数据库
├── compose.test.yml             # 测试数据库
├── .gitignore
│
├── packages/
│   └── shared/                  # @lavaanime/shared  前后端共享类型
│       ├── src/
│       │   ├── api.ts           # ApiResponse<T>, PaginatedData<T>
│       │   ├── models.ts        # AnimeItem, UserInfo, BangumiData, etc.
│       │   └── index.ts         # barrel export
│       └── tsconfig.json
│
└── apps/
    ├── server/                 # @lavaanime/server  Express 后端
    │   ├── main.ts             # Express 入口：监听端口、启动服务
    │   ├── app.ts              # Express 应用创建：挂载中间件、路由、生产态静态文件
    │   ├── common/             # 底层工具与基础设施（禁止依赖上层）
    │   │   ├── database/
    │   │   │   ├── connection.ts   # DB 连接（Drizzle ORM + mysql2 + 自动迁移）
    │   │   │   └── schema/         # Drizzle ORM 表定义（10 张表）
    │   │   ├── api-clients/        # Bangumi / AList API 客户端
    │   │   ├── response/           # 统一 HTTP 响应封装 (200/400/401/403/404/429/500/503)
    │   │   ├── cache.ts            # 内存缓存 + GC
    │   │   └── tools/              # logger, validate 等
    │   ├── middleware/             # auth, logger, preprocess, validate
    │   ├── routes/v2/              # 路由注册（只导入 Controller + Middleware）
    │   ├── controllers/v2/         # HTTP 请求处理（不直接操作 SQL）
    │   ├── services/v2/            # 业务逻辑与数据访问（禁止操作 req/res）
    │   ├── schemas/v2/             # Zod 请求参数校验
    │   ├── tasks/v2/               # 定时/手动同步脚本
    │   ├── tests/                  # Vitest 测试（241 用例）
    │   ├── drizzle/                # Drizzle ORM 迁移文件
    │   └── drizzle.config.ts
    │
    └── web/                     # @lavaanime/web      Nuxt 3 前端 SPA (ssr: false)
        ├── nuxt.config.ts
        ├── app.vue
        ├── pages/ / components/ / composables/
        └── package.json
```

## 分层职责与依赖规则（server 包内部）

```
routes → controllers → services → common
routes → controllers → schemas
middleware → services / common
tasks → services / common
```

- **Common 层绝对不允许**出现指向 `controllers` / `services` / `routes` / `middleware` / `tasks` 的 import。
- Controller 禁止直接执行 SQL 或调用外部 HTTP API。
- Service 禁止操作 `req` / `res`。
- 路由层只导入 Controller 和 Middleware。

## 命名规范（server 包内部）

| 层级 | 文件命名 | 函数/变量命名 |
|------|----------|--------------|
| 路由 | `routes/v2/user.ts` | `userRouter` |
| Controller | `controllers/v2/user/login.ts` | `userLogin`（不加 `API` 后缀） |
| Service | `services/v2/user/auth.ts` | `verifyPassword` |
| Middleware | `middleware/auth/require-auth.ts` | `requireLogin` |
| Schema | `schemas/v2/user/login.ts` | Zod schema 对象 |
| 工具/响应 | `common/response/not-found.ts` | `notFound` |

## 前端圆角与弹窗规范

### 语义化圆角（5 档，单点维护）
- 所有圆角档位定义在 `apps/web/assets/css/surface.css` 的 `:root`（浅/深共用，**不要**在 `html.dark` 重复定义）：
  - `--radius-xs: 6px`：小徽标/Tag、进度条、骨架小条、紧贴小元素；
  - `--radius-control: 10px`：按钮、输入框、下拉框、分页项、分段条内块、内嵌小块、**番剧封面/海报**；
  - `--radius-card: 12px`：常规卡片 `NCard`、`.surface-card` 容器、功能瓷砖、提示条 `NAlert`、Popover/Dropdown 浮层；
  - `--radius-modal: 16px`：弹窗 `UniModal`/`NModal`/`NDialog`、抽屉 `NDrawer`；
  - `--radius-pill: 9999px`：头像、开关、圆形图标按钮（含悬浮返回圆钮）、胶囊筛选标签、移动端底部悬浮胶囊导航与选中内胶囊。
- Tailwind 语义类统一使用 `rounded-xs` / `rounded-control` / `rounded-card` / `rounded-modal` / `rounded-pill`；旧类仅作兼容别名（`sm/DEFAULT/md -> xs`、`lg -> control`、`xl -> card`、`2xl/3xl -> modal`、`full -> pill`），新代码禁止再写旧类或任意值 `rounded-[...]`。
- Naive UI 组件圆角统一由 `apps/web/components/ThemeProvider.vue` 的 `sharedRadiusThemeOverrides` 控制，浅/深主题共用，并引用上述 CSS 变量；**禁止**在 `NCard` / `NAlert` / `NModal` 等组件上写 `!rounded-*` 或内联 `border-radius`。
- 嵌套法则：外层圆角 ≥ 内层圆角，相邻层通常差 1 档；紧贴嵌套尽量满足 `外层 ≈ 内层 + 间距`，禁止外方内圆。播放器视频画面（`#player-target-pc` / `#player-target-mobile`）保持 `rounded-xs` 6px 克制处理；全屏/全宽浮层与移动端全宽抽屉（加 `full-bleed-drawer`）保持贴边直角。
- 改档位只改 `surface.css` 中 5 个变量；Tailwind 与 Naive UI 主题会自动跟随，深浅色不要分开定义圆角。

### 弹窗规范（UniModal）
- 新弹窗优先使用 `apps/web/components/Uni/Modal.vue`（Nuxt 自动导入为 `<UniModal>`），不要直接手写 `NModal` 或裸 `div rounded-modal`。
- 统一特性：`v-model:show` 控制显隐；`title` / `subtitle` / `icon` 生成统一圆润头部与 `rounded-pill` 关闭按钮；`size`（`sm 380 / md 460 / lg 600 / xl 860`）或 `maxWidth` 自动以 `min(92vw, ...)` 适配手机宽度；内容 `max-h-[85vh]` 内部滚动；插槽支持 `#icon`、`#header`、`#header-extra`、`#footer`；背景浅色纯白 / 深色 `#18181c`，无边框。
- 保留原有交互体验：必要时传 `:mask-closable` / `:close-on-esc`；监听 `@update:show`、`@close`、`@after-leave`。表单、确认/取消按钮的 loading 与关闭回调必须完整保留。
- 页面视觉方向：无背景图页面优先采用无外层大卡片的开放式分区排版，卡片以无边框浅灰 `.surface-card` / `NCard` 为主，保持克制留白与统一圆角。

### 全站页面容器与边距规范（ContainerPage）

- 页面根统一使用自动导入的 `<ContainerPage width="default|narrow|admin">`；传 `title`（或提供 `#trailing`）即由容器内置渲染统一悬浮顶栏，不传 `title` 且无 `#trailing` 则无顶栏（一级页/播放页）。禁止页面/布局裸写 `container mx-auto px-* max-w-*` 壳层或 `<NavBarTopNav inner-class="...">`，禁止恢复 `ContainerPageMobileFull` / `body-class`。
- 正文三层骨架，各自独占不同 CSS 物理属性：`.page-pad`（仅左右 `--page-px`）→ `.page-track`（居中轨道 `--page-track-w`，左右 auto margin）→ `.page-measure`（档位最大宽 `--page-measure-w`，左右 auto margin）。**正文容器一律在右侧内容区里水平对称居中**，左右留白严格相等。
- 宽度档位：`default` 1280px 自身居中；左右双栏且含两列赞助商卡片网格的 `/help` 使用 `default` 1280px（共享 `LeftMenuRightContent` 移动端纵向 `gap-y-6` 24px，桌面列间距 `lg:gap-x-10` 40px / `xl:gap-x-12` 48px；`/help` 在 `xl` 下左栏约 331px、赞助商卡片每张约 158px，不再挤成细条）；`narrow` 960px 仅保留真正的单栏阅读/列表/轻量表单与个人资料多栏菜单页（更新日志、邀请好友、Bangumi Wiki 角色/人物详情、`/user/info/*` 布局），同样在内容区里自身水平对称居中，**禁止再贴靠 1280px 轨道左缘**；`auth` 448px 卡片列居中；`admin` 由 `layouts/admin.vue` 持有容器，在后台内容区流式满宽（`--page-max-admin: none`；改具体 px 即居中限宽），后台子页根节点不得再写边距/限宽类。
- 三档左右内边距 `--page-px`：`<768 16px` / `768–1023 24px` / `≥1024 32px`；所有页面容器 token（`--page-max-*`、`--page-pt-*`、`--page-pb-*`、`--page-sticky-top`、`--page-rail-w`）统一在 `apps/web/assets/css/surface.css` 维护，浅/深共用，禁止在 `html.dark` 分叉。
- 顶栏 `<NavBarTopNav>` 仅由 `ContainerPage`（及 `layouts/auth.vue`）渲染，作为 App 窗口框架**铺满右侧内容区全宽**：不套 `.page-track` / `.page-measure`，外层与内行均 100% 宽，只包一层 `.page-pad` 保留响应式 `--page-px`；顶部向下 8 段淡出渐变层 `100%` 铺满内容区。桌面端（`1024 / 1280 / 1440 / 1920`）返回圆钮/后台标题恒停在侧栏右侧 `32px`（无侧栏 `x=32`，前台 `x=116`，后台含 240 侧栏 `x=356`），右侧操作钮恒停窗口最右侧 `32px`；内容区宽度不超过档位上限（手机/平板 `<1024` 及中宽）时顶栏与正文首块左右边线 `0px` 齐平。
- 局部通栏用 `.page-bleed-x`（播放页手机用 `.page-bleed-media`，`width:auto` + 负 margin，禁止叠加 `w-full`）；视口底部吸底条用 `.page-dock` 内嵌 `.page-pad/.page-track/.page-measure`；底部留白只由 `<ContainerPage :bottom="auto|plain|tabbar|dock|float">` 输出 `.page-pb-*`，布局壳层不再写底部 padding。
- 管理后台 `layouts/admin.vue`：`<1280px` 抽屉模式（1024–1279 小笔记本内容宽 876px，顶栏右上 `xl:hidden` 抽屉钮 + CloseWatcher），`≥1280px` 常驻 240px 侧栏；`<1024px` 一级页保持 5 项悬浮底栏与透明顶栏。
- 修改页面结构后必须跑 `pnpm test:web`：`apps/web/tests/page-container.test.ts` 以零白名单 AST 源码契约强制上述规则（白名单恒为空）。

## 关键命令

所有命令在仓库根目录执行：

```bash
# 开发
pnpm dev              # 并行启动前后端（Server tsx watch :8090 + Web Nuxt :3000）

# 构建
pnpm build            # 全量构建（shared → web → server），构建后 pnpm start 即可启动

# 类型 / 测试
pnpm typecheck        # 所有包类型检查
pnpm start            # 生产启动（:8090，自动托管前端静态文件）
pnpm test:full        # 全流程测试（启动 test db → 运行测试 → 停止清理） ⭐ 常规测试唯一推荐方式
pnpm test             # 运行全部测试（需要自行启动 test db，仅用于调试时避免反复启停 db）
pnpm test:web         # 仅运行前端纯逻辑单元测试（无需数据库，test:full 也会执行）

# 数据库
pnpm db:generate      # 生成 Drizzle 迁移文件
pnpm db:push          # 直接推送 schema
pnpm db:migrate       # 执行 Drizzle 迁移

# 同步
pnpm sync             # 刷新 AList 番剧列表，并补齐 Bangumi cache 行
```

## 生产部署

Nuxt 前端构建为纯静态文件（`ssr: false`），Express 自动托管：

```bash
pnpm build             # 一次性构建所有包
pnpm start             # Express :8090 → API + 前端静态文件（同端口）
```

前端 API 调用使用同源相对路径，无需配置 `SERVER_BASE_URL`。

## 配置文件

复制 `.env.example` 为 `.env` 并填入实际值：

```bash
cp apps/server/.env.example apps/server/.env
```

环境变量说明：

- `MYSQL_URL` — 数据库连接 URL（`mysql://user:password@host:port/database`）
- `BANGUMI_API_HOST` — Bangumi API 域名
- `LOG_LEVEL` / `LOG_DIR` / `LOG_FILE` — 日志配置
- `SECURITY_*` — 安全相关（trustProxy / 登录重试 / 封禁 / Token 过期）
- 存储节点配置已迁移到数据库 `drives` + `connection_configs` 表
- 运行时动态配置（如 Bangumi 缓存策略、首页 Header）存储在数据库 `settings` 表

## 数据库

程序启动时会自动：
1. `CREATE DATABASE IF NOT EXISTS`（如数据库不存在）
2. 执行 Drizzle ORM 迁移（读取 `drizzle/` 目录下的迁移文件）
3. 执行连接健康检查

开发环境可用 `docker compose -f compose.dev.yml up` 启动 MariaDB。

## 注意事项

- 所有 API 响应使用 `common/response/` 的统一函数，格式为 `{ code, message, data? }`。
- 外部 API 调用统一封装在 `common/api-clients/` 下。
- `tasks/` 中的脚本应尽量复用 `services/` 的逻辑，避免直接写 SQL。
- 前端通过 `@lavaanime/shared` 包引用后端类型，修改 schema 时同步更新 shared 包类型。
