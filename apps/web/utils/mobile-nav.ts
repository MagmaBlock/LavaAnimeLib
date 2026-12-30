/**
 * 手机/桌面导航与返回逻辑纯函数工具（零 Vue / Nuxt 依赖，便于 Node 环境单测）。
 */

export interface RouteLike {
  name?: string | symbol | null;
  path?: string;
}

export const MOBILE_PRIMARY_TAB_NAMES = [
  "index",
  "search-value",
  "anime-index",
  "user",
  "admin",
] as const;

const MOBILE_PRIMARY_SET: ReadonlySet<string> = new Set(MOBILE_PRIMARY_TAB_NAMES);

function routeNameOf(route: RouteLike): string {
  return typeof route.name === "string" ? route.name : "";
}

function pathnameOf(value: string | undefined | null): string {
  return (value ?? "").split(/[?#]/, 1)[0] || "/";
}

/** 是否后台路由（含 /admin 与所有 /admin/* 子页） */
export function isAdminRoute(route: RouteLike): boolean {
  const name = routeNameOf(route);
  if (name) return name === "admin" || name.startsWith("admin-");
  const path = pathnameOf(route.path);
  return path === "/admin" || path.startsWith("/admin/");
}

/** 是否个人资料子页（/user/info/*） */
export function isUserInfoRoute(route: RouteLike): boolean {
  const name = routeNameOf(route);
  if (name) return name.startsWith("user-info-");
  const path = pathnameOf(route.path);
  return path === "/user/info" || path.startsWith("/user/info/");
}

/** 是否认证流程路由（/auth/*） */
export function isAuthRoute(route: RouteLike): boolean {
  const name = routeNameOf(route);
  if (name) return name.startsWith("auth-");
  const path = pathnameOf(route.path);
  return path === "/auth" || path.startsWith("/auth/");
}

/**
 * 是否一级 Tab 页（手机显示底部大胶囊栏的 5 个主 Tab 路由）。
 * 管理后台（/admin 与全部 /admin/* 子页）无论手机还是桌面都是一级界面，必须保留底栏；
 * search 按段边界匹配，避免把 /search-bgm 误判为搜索一级页。
 */
export function isPrimaryMobileRoute(route: RouteLike): boolean {
  if (isAdminRoute(route)) return true;
  const name = routeNameOf(route);
  if (name) return MOBILE_PRIMARY_SET.has(name);
  const path = pathnameOf(route.path);
  if (path === "/" || path === "/anime-index" || path === "/user") return true;
  return path === "/search" || path.startsWith("/search/");
}

/** 手机端是否显示底部大胶囊 TabBar（仅一级页，管理后台同样保留） */
export function shouldShowMobileTabBar(route: RouteLike): boolean {
  return isPrimaryMobileRoute(route) && !isAuthRoute(route);
}

export type NavigationMode = "push" | "replace";

/**
 * App 式系统返回键历史整理规则：
 * 1. 一级底栏互切（主页 / 搜索 / 索引 / 我的 / 后台）：replace，避免返回键在底栏间横跳；
 *    管理后台同样是一级界面，与另外 4 个一级页互切也用 replace。
 * 2. 后台侧栏/抽屉子页互切（/admin 与 /admin/*）：replace，可随时切回任意一级页。
 * 3. 个人资料子页（/user/info/*）互切：replace，返回键一步退回 /user。
 * 4. 其余跨层级导航维持 push。
 */
export function resolveNavigationMode(
  current: RouteLike,
  target: RouteLike,
): NavigationMode {
  if (isPrimaryMobileRoute(current) && isPrimaryMobileRoute(target)) {
    return "replace";
  }
  if (isAdminRoute(current) && isAdminRoute(target)) {
    return "replace";
  }
  if (isUserInfoRoute(current) && isUserInfoRoute(target)) {
    return "replace";
  }
  return "push";
}

/** 导航 Tab 是否高亮（底栏与桌面左侧栏共用） */
export function isNavItemActive(itemName: string, route: RouteLike): boolean {
  if (itemName === "admin") return isAdminRoute(route);
  const name = routeNameOf(route);
  if (itemName === "airing-schedule") {
    return name ? name === "airing-schedule" : pathnameOf(route.path) === "/airing-schedule";
  }
  if (name) return name === itemName;
  const path = pathnameOf(route.path);
  switch (itemName) {
    case "index":
      return path === "/";
    case "search-value":
      return path === "/search" || path.startsWith("/search/");
    case "anime-index":
      return path === "/anime-index";
    case "user":
      return path === "/user";
    default:
      return false;
  }
}

/** 当前激活 Tab 在 tabNames 中的下标，未匹配返回 -1 */
export function computeActiveTabIndex(
  tabNames: readonly string[],
  route: RouteLike,
): number {
  return tabNames.findIndex((name) => isNavItemActive(name, route));
}

/**
 * 底栏内激活胶囊样式：宽为单槽宽（扣除左右 inset），用 translateX(n*100%) 精确横移 n 个槽位。
 */
export function computeActivePillStyle(
  activeIndex: number,
  count: number,
  insetPx = 6,
): { width: string; transform: string; opacity: string } {
  const safeCount = Math.max(1, Math.floor(count) || 1);
  const valid =
    Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < safeCount;
  const safeInset = Number.isFinite(insetPx) ? insetPx : 6;
  return {
    width: `calc((100% - ${safeInset * 2}px) / ${safeCount})`,
    transform: `translateX(${(valid ? activeIndex : 0) * 100}%)`,
    opacity: valid ? "1" : "0",
  };
}

/** 计算底栏内胶囊像素几何，便于测试核对 translateX 百分比与实际像素严格对齐 */
export function computePillSlotMetrics(
  containerWidthPx: number,
  count: number,
  activeIndex: number,
  insetPx = 6,
) {
  const slotWidth = (containerWidthPx - insetPx * 2) / count;
  return {
    slotWidth,
    leftPx: insetPx + activeIndex * slotWidth,
    rightPx: containerWidthPx - insetPx - (count - 1 - activeIndex) * slotWidth,
  };
}

export const TAB_DRAG_THRESHOLD_PX = 6;

export interface TabDragTrack {
  count: number;
  insetPx: number;
  innerWidth: number;
  slotWidth: number;
  maxOffsetPx: number;
}

/** 底栏拖动轨道几何：横向可用宽度 = 胶囊外宽 - 左右内缩，每槽等宽，位移原地起算（0 表示第一格左缘）。 */
export function computeTabDragTrack(
  containerWidthPx: number,
  count: number,
  insetPx = 6,
): TabDragTrack {
  const safeCount = Math.max(1, Math.floor(count) || 1);
  const safeWidth =
    Number.isFinite(containerWidthPx) && containerWidthPx > 0
      ? containerWidthPx
      : 0;
  const safeInset =
    Number.isFinite(insetPx) && insetPx >= 0 ? insetPx : 6;
  const innerWidth = Math.max(0, safeWidth - safeInset * 2);
  const slotWidth = innerWidth / safeCount;
  return {
    count: safeCount,
    insetPx: safeInset,
    innerWidth,
    slotWidth,
    maxOffsetPx: Math.max(0, (safeCount - 1) * slotWidth),
  };
}

/** 指针按住后是否已进入横向拖动（超过 6px 且横向位移占主导，避免误触纵向滚动）。 */
export function shouldBeginTabDrag(
  deltaX: number,
  deltaY: number,
  thresholdPx = TAB_DRAG_THRESHOLD_PX,
): boolean {
  const dx = Number.isFinite(deltaX) ? Math.abs(deltaX) : 0;
  const dy = Number.isFinite(deltaY) ? Math.abs(deltaY) : 0;
  const threshold =
    Number.isFinite(thresholdPx) && thresholdPx >= 0
      ? thresholdPx
      : TAB_DRAG_THRESHOLD_PX;
  return dx > threshold && dx > dy;
}

/**
 * 拖动时内胶囊的 1:1 像素位移：从起手槽位左缘加上手指位移，并严格夹紧在轨道 [0, maxOffset] 内。
 */
export function resolveTabDragOffset(
  startIndex: number,
  deltaX: number,
  containerWidthPx: number,
  count: number,
  insetPx = 6,
) {
  const track = computeTabDragTrack(containerWidthPx, count, insetPx);
  const safeIndex = Number.isFinite(startIndex)
    ? Math.min(Math.max(Math.round(startIndex), 0), track.count - 1)
    : 0;
  const startOffsetPx = safeIndex * track.slotWidth;
  const safeDeltaX = Number.isFinite(deltaX) ? deltaX : 0;
  const offsetPx = Math.min(
    Math.max(startOffsetPx + safeDeltaX, 0),
    track.maxOffsetPx,
  );
  return {
    track,
    startIndex: safeIndex,
    startOffsetPx,
    offsetPx,
  };
}

/** 根据内胶囊左缘像素位移求最近槽位（左缘 + 半槽宽 = 胶囊中心，对槽位中心四舍五入）。 */
export function computeTabIndexFromOffset(
  offsetPx: number,
  containerWidthPx: number,
  count: number,
  insetPx = 6,
): number {
  const track = computeTabDragTrack(containerWidthPx, count, insetPx);
  if (track.slotWidth <= 0) return 0;
  const safeOffset = Number.isFinite(offsetPx) ? offsetPx : 0;
  return Math.min(
    track.count - 1,
    Math.max(0, Math.round(safeOffset / track.slotWidth)),
  );
}

/** 一次拖动指针位移对应的轨道像素位移与目标 Tab 下标。 */
export function resolveTabDragTarget(
  startIndex: number,
  deltaX: number,
  containerWidthPx: number,
  count: number,
  insetPx = 6,
) {
  const resolved = resolveTabDragOffset(
    startIndex,
    deltaX,
    containerWidthPx,
    count,
    insetPx,
  );
  return {
    ...resolved,
    targetIndex: computeTabIndexFromOffset(
      resolved.offsetPx,
      containerWidthPx,
      count,
      insetPx,
    ),
  };
}

export interface SafeBackOptions {
  historyBack?: unknown;
  fallback?: unknown;
  currentPath?: string;
  alwaysFallback?: boolean;
}

export type BackAction = { type: "back" } | { type: "replace"; to: string };

function extractFallbackPath(value: unknown): unknown {
  if (
    value !== null &&
    typeof value === "object" &&
    "path" in (value as Record<string, unknown>)
  ) {
    return (value as Record<string, unknown>).path;
  }
  return value;
}

/** 仅接受同源站内绝对路径（以单个 / 开头，排除 // 外链、反斜杠混淆与控制字符） */
export function sanitizeInternalPath(value: unknown, fallback = "/"): string {
  const raw = extractFallbackPath(value);
  if (typeof raw === "string") {
    if (
      raw.startsWith("/") &&
      !raw.startsWith("//") &&
      !raw.includes("\\") &&
      !/[\r\n\0]/.test(raw)
    ) {
      return raw;
    }
  }
  return fallback;
}

/**
 * 统一安全返回决策：
 * - alwaysFallback：始终 router.replace 到 fallback（如后台子页统一回 /admin）。
 * - 有安全站内上一页（Vue Router history.state.back 为同源路径、非 /auth/*、pathname 与当前不同）：router.back()。
 * - 直达分享链接 / 外部来源 / 会退回登录页 / 同页参数打转：router.replace(fallback)，避免跳出本站或返回死循环。
 */
export function resolveBackAction(options: SafeBackOptions): BackAction {
  const safeFallback = sanitizeInternalPath(options.fallback, "/");
  if (options.alwaysFallback) {
    return { type: "replace", to: safeFallback };
  }

  const historyBack = sanitizeInternalPath(options.historyBack, "");
  if (!historyBack) {
    return { type: "replace", to: safeFallback };
  }

  const backPathname = pathnameOf(historyBack);
  if (backPathname === "/auth" || backPathname.startsWith("/auth/")) {
    return { type: "replace", to: safeFallback };
  }

  const currentPathname = options.currentPath
    ? pathnameOf(options.currentPath)
    : "";
  if (currentPathname && backPathname === currentPathname) {
    return { type: "replace", to: safeFallback };
  }

  return { type: "back" };
}

/** 认证流程页的返回兜底路由：登录页回首页，注册/找回密码回登录页 */
export function getAuthRouteFallback(route: RouteLike): string {
  const name = routeNameOf(route);
  const path = pathnameOf(route.path);
  if (
    name === "auth-register" ||
    name === "auth-forgot-password" ||
    path === "/auth/register" ||
    path.startsWith("/auth/forgot-password")
  ) {
    return "/auth/login";
  }
  return "/";
}

export const ADMIN_ROUTE_TITLES: Record<string, string> = {
  admin: "仪表盘",
  "admin-header": "主页头图",
  "admin-index-activity": "索引页活动",
  "admin-vote": "新番投票管理",
  "admin-site-code": "站点代码",
  "admin-site-info": "站点信息",
  "admin-home-collection": "首页推荐位",
  "admin-mail": "邮件服务",
  "admin-anime": "番剧编辑",
  "admin-drive": "存储节点",
  "admin-file-index": "文件索引",
  "admin-bangumi-cache": "Bangumi 缓存",
  "admin-bangumi-image": "封面图镜像",
  "admin-danmaku": "弹幕源",
  "admin-user": "用户管理",
  "admin-online": "实时在线",
  "admin-invite": "邀请码管理",
};

export function getAdminRouteTitle(route: RouteLike): string {
  const name = routeNameOf(route);
  return ADMIN_ROUTE_TITLES[name] ?? "管理员后台";
}

export const USER_INFO_ROUTE_TITLES: Record<string, string> = {
  "user-info-avatar": "修改头像",
  "user-info-name": "修改用户名",
  "user-info-email": "邮箱管理",
  "user-info-password": "修改密码",
};

export function getUserInfoRouteTitle(route: RouteLike): string {
  const name = routeNameOf(route);
  return USER_INFO_ROUTE_TITLES[name] ?? "个人信息";
}

export interface PlayerBackVisibilityInput {
  controlsShown: boolean;
  playing: boolean;
  fullscreen: boolean;
  fullscreenWeb: boolean;
  locked: boolean;
  loading: boolean;
  hasActiveSource: boolean;
  noBrowser: boolean;
  playerError: boolean;
}

/**
 * 播放器左上角返回钮显隐规则：
 * - 锁定态最高优先级：防误触锁屏期间除播放器自身解锁按钮外不显示任何可交互控件，
 *   即使轻点画面呼出控制栏、加载态或报错兜底也不出现，解锁后立即恢复正常；
 * - 全屏（原生或网页全屏）时隐藏，让位全屏控件；
 * - 加载中 / 无有效播放源 / 需外部播放器 / 播放报错时兜底常显；
 * - 正常播放时与播放器控制栏显隐严格联动（暂停时控制栏常显 + !playing 双保险）。
 */
export function resolvePlayerBackVisible(
  input: PlayerBackVisibilityInput,
): boolean {
  if (input.locked) return false;
  if (input.fullscreen || input.fullscreenWeb) return false;
  if (
    input.loading ||
    !input.hasActiveSource ||
    input.noBrowser ||
    input.playerError
  ) {
    return true;
  }
  return input.controlsShown || !input.playing;
}
