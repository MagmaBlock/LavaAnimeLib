import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ADMIN_ROUTE_TITLES,
  MOBILE_PRIMARY_TAB_NAMES,
  computeActivePillStyle,
  computeActiveTabIndex,
  computePillSlotMetrics,
  computeTabDragTrack,
  computeTabIndexFromOffset,
  getAdminRouteTitle,
  getAuthRouteFallback,
  getUserInfoRouteTitle,
  isAdminRoute,
  isNavItemActive,
  isPrimaryMobileRoute,
  isUserInfoRoute,
  resolveBackAction,
  resolveNavigationMode,
  resolvePlayerBackVisible,
  resolveTabDragOffset,
  resolveTabDragTarget,
  sanitizeInternalPath,
  shouldBeginTabDrag,
  shouldShowMobileTabBar,
  TAB_DRAG_THRESHOLD_PX,
} from "../utils/mobile-nav";

describe("一级 / 二级路由分级与底栏显隐", () => {
  it("5 个一级 Tab（含管理后台）显示底部大胶囊栏", () => {
    const primaryCases = [
      { name: "index", path: "/" },
      { name: "search-value", path: "/search" },
      { name: "search-value", path: "/search/孤独摇滚" },
      { name: "anime-index", path: "/anime-index" },
      { name: "user", path: "/user" },
      { name: "admin", path: "/admin" },
      { name: "admin-vote", path: "/admin/vote" },
      { name: "admin-user", path: "/admin/user" },
    ];
    for (const route of primaryCases) {
      expect(isPrimaryMobileRoute(route)).toBe(true);
      expect(shouldShowMobileTabBar(route)).toBe(true);
    }
    expect(MOBILE_PRIMARY_TAB_NAMES).toEqual([
      "index",
      "search-value",
      "anime-index",
      "user",
      "admin",
    ]);

    // 管理后台全部 17 个板块（含 /admin 与所有 /admin/* 子页）都是一级页，手机端不隐藏底栏
    for (const name of Object.keys(ADMIN_ROUTE_TITLES)) {
      const path = name === "admin" ? "/admin" : `/admin/${name.replace(/^admin-/, "")}`;
      expect(isPrimaryMobileRoute({ name, path })).toBe(true);
      expect(shouldShowMobileTabBar({ name, path })).toBe(true);
    }

    const secondaryCases = [
      { name: "help", path: "/help" },
      { name: "about-update", path: "/about/update" },
      { name: "airing-schedule", path: "/airing-schedule" },
      { name: "vote-id", path: "/vote" },
      { name: "vote-id", path: "/vote/12" },
      { name: "anime-la", path: "/anime" },
      { name: "anime-la", path: "/anime/123" },
      { name: "user-invite", path: "/user/invite" },
      { name: "user-history", path: "/user/history" },
      { name: "user-info-avatar", path: "/user/info/avatar" },
      { name: "user-info-name", path: "/user/info/name" },
      { name: "user-info-email", path: "/user/info/email" },
      { name: "user-info-password", path: "/user/info/password" },
      { name: "search-bgm-value", path: "/search-bgm" },
      { name: "search-bgm-value", path: "/search-bgm/123" },
      { name: "bangumi-wiki-character-id", path: "/bangumi-wiki/character/1" },
      { name: "bangumi-wiki-person-id", path: "/bangumi-wiki/person/1" },
      { name: "auth-login", path: "/auth/login" },
      { name: "auth-register", path: "/auth/register" },
      { name: "auth-forgot-password", path: "/auth/forgot-password" },
    ];
    for (const route of secondaryCases) {
      expect(isPrimaryMobileRoute(route)).toBe(false);
      expect(shouldShowMobileTabBar(route)).toBe(false);
    }
  });

  it("name 缺失时按 path 段边界判断，绝不把 /search-bgm 或 /user/invite 当一级页", () => {
    expect(isPrimaryMobileRoute({ path: "/" })).toBe(true);
    expect(isPrimaryMobileRoute({ path: "/search/xxx?a=1" })).toBe(true);
    expect(isPrimaryMobileRoute({ path: "/search-bgm" })).toBe(false);
    expect(isPrimaryMobileRoute({ path: "/search-bgm/123" })).toBe(false);
    expect(isPrimaryMobileRoute({ path: "/user" })).toBe(true);
    expect(isPrimaryMobileRoute({ path: "/user/invite" })).toBe(false);
    expect(isPrimaryMobileRoute({ path: "/anime/123" })).toBe(false);
    expect(isPrimaryMobileRoute({ path: "/admin" })).toBe(true);
    expect(isPrimaryMobileRoute({ path: "/admin/vote?poll=3" })).toBe(true);
    expect(shouldShowMobileTabBar({ path: "/admin/vote" })).toBe(true);
    expect(isPrimaryMobileRoute({ path: "/adminfoo" })).toBe(false);
  });

  it("后台路由识别与高亮规则", () => {
    expect(isAdminRoute({ name: "admin", path: "/admin" })).toBe(true);
    expect(isAdminRoute({ name: "admin-user", path: "/admin/user" })).toBe(true);
    expect(isAdminRoute({ path: "/admin/vote?poll=3" })).toBe(true);
    expect(isAdminRoute({ name: "user", path: "/user" })).toBe(false);

    expect(isNavItemActive("search-value", { name: "search-value", path: "/search/1" })).toBe(true);
    expect(isNavItemActive("search-value", { name: "search-bgm-value", path: "/search-bgm/1" })).toBe(false);
    expect(isNavItemActive("anime-index", { name: "anime-index", path: "/anime-index" })).toBe(true);
    expect(isNavItemActive("anime-index", { name: "anime-la", path: "/anime/1" })).toBe(false);
    expect(isNavItemActive("admin", { name: "admin-user", path: "/admin/user" })).toBe(true);

    const tabsWithAdmin = [...MOBILE_PRIMARY_TAB_NAMES];
    expect(tabsWithAdmin).toEqual(["index", "search-value", "anime-index", "user", "admin"]);
    expect(computeActiveTabIndex(tabsWithAdmin, { name: "index", path: "/" })).toBe(0);
    expect(computeActiveTabIndex(tabsWithAdmin, { name: "user", path: "/user" })).toBe(3);
    expect(computeActiveTabIndex(tabsWithAdmin, { name: "admin", path: "/admin" })).toBe(4);
    expect(computeActiveTabIndex(tabsWithAdmin, { name: "admin-vote", path: "/admin/vote" })).toBe(4);
    expect(computeActiveTabIndex(tabsWithAdmin, { path: "/admin/vote" })).toBe(4);
  });

  it("后台 17 个子页与个人信息 4 个子页都有明确顶栏标题", () => {
    expect(Object.keys(ADMIN_ROUTE_TITLES)).toHaveLength(17);
    for (const [name, title] of Object.entries(ADMIN_ROUTE_TITLES)) {
      expect(title.length).toBeGreaterThan(0);
      expect(getAdminRouteTitle({ name, path: "/" })).toBe(title);
    }
    expect(getAdminRouteTitle({ name: "admin-unknown", path: "/admin/x" })).toBe("管理员后台");

    const infoTitles = [
      ["user-info-avatar", "修改头像"],
      ["user-info-name", "修改用户名"],
      ["user-info-email", "邮箱管理"],
      ["user-info-password", "修改密码"],
    ] as const;
    for (const [name, title] of infoTitles) {
      expect(getUserInfoRouteTitle({ name, path: "/user/info" })).toBe(title);
    }
  });
});

describe("底栏内激活胶囊位置与几何计算", () => {
  it("4 项与 5 项的样式宽度、位移和可见性精确", () => {
    for (let i = 0; i < 4; i++) {
      expect(computeActivePillStyle(i, 4)).toEqual({
        width: "calc((100% - 12px) / 4)",
        transform: `translateX(${i * 100}%)`,
        opacity: "1",
      });
    }
    for (let i = 0; i < 5; i++) {
      expect(computeActivePillStyle(i, 5)).toEqual({
        width: "calc((100% - 12px) / 5)",
        transform: `translateX(${i * 100}%)`,
        opacity: "1",
      });
    }
  });

  it("越界或未激活时隐藏胶囊且不产生非法位移", () => {
    expect(computeActivePillStyle(-1, 5).opacity).toBe("0");
    expect(computeActivePillStyle(5, 5).opacity).toBe("0");
    expect(computeActivePillStyle(99, 4).transform).toBe("translateX(0%)");
    expect(computeActivePillStyle(0, 0).width).toBe("calc((100% - 12px) / 1)");
  });

  it("360px 与 375px 宽度下，translateX 百分比移动距离与像素槽宽严格一致", () => {
    for (const screenWidth of [360, 375]) {
      const containerWidth = screenWidth - 32; // 左右各 16px 外边距
      for (const count of [4, 5]) {
        for (let idx = 0; idx < count; idx++) {
          const style = computeActivePillStyle(idx, count, 6);
          const metrics = computePillSlotMetrics(containerWidth, count, idx, 6);
          const elementWidth = (containerWidth - 12) / count;
          // 模拟 CSS：left: 6px + translateX(n*100%) 作用于元素自身宽度 elementWidth
          const simulatedLeft = 6 + idx * elementWidth;
          expect(elementWidth).toBeCloseTo(metrics.slotWidth, 8);
          expect(simulatedLeft).toBeCloseTo(metrics.leftPx, 8);
          expect(simulatedLeft).toBeGreaterThanOrEqual(6);
          expect(simulatedLeft + elementWidth).toBeLessThanOrEqual(containerWidth - 6 + 1e-8);
          expect(style.opacity).toBe("1");
        }
      }
    }
  });
});

describe("统一安全返回 resolveBackAction", () => {
  it("有安全站内上一页时正常 router.back()", () => {
    expect(
      resolveBackAction({
        historyBack: "/user",
        fallback: "/",
        currentPath: "/user/invite",
      }),
    ).toEqual({ type: "back" });

    // 角色详情链 pathname 不同，允许逐级返回
    expect(
      resolveBackAction({
        historyBack: "/bangumi-wiki/character/1",
        fallback: "/",
        currentPath: "/bangumi-wiki/character/2",
      }),
    ).toEqual({ type: "back" });
  });

  it("直达链接 / 外部来源 / PWA 冷启动时 replace 到兜底路由，绝不执行 back", () => {
    for (const bad of [null, undefined, "", "https://bgm.tv/subject/1", "//evil.com", "/\\evil.com", 42]) {
      expect(
        resolveBackAction({
          historyBack: bad,
          fallback: "/user",
          currentPath: "/user/invite",
        }),
      ).toEqual({ type: "replace", to: "/user" });
    }
  });

  it("不会退回登录页，也不会在同 pathname 的不同 query 间打转", () => {
    expect(
      resolveBackAction({
        historyBack: "/auth/login?redirect=/anime/1",
        fallback: "/",
        currentPath: "/anime/1",
      }),
    ).toEqual({ type: "replace", to: "/" });

    expect(
      resolveBackAction({
        historyBack: "/help?article=A",
        fallback: "/user",
        currentPath: "/help?article=B",
      }),
    ).toEqual({ type: "replace", to: "/user" });
  });

  it("alwaysFallback 强制回指定上级页；非法 fallback 清洗为 /", () => {
    expect(
      resolveBackAction({
        historyBack: "/admin/user",
        fallback: "/admin",
        currentPath: "/admin/vote",
        alwaysFallback: true,
      }),
    ).toEqual({ type: "replace", to: "/admin" });

    expect(sanitizeInternalPath("//evil.com", "/")).toBe("/");
    expect(
      resolveBackAction({
        historyBack: null,
        fallback: "javascript:alert(1)",
        currentPath: "/help",
      }),
    ).toEqual({ type: "replace", to: "/" });
  });
});

describe("播放器左上角返回钮显隐联动规则", () => {
  const base = {
    controlsShown: true,
    playing: true,
    fullscreen: false,
    fullscreenWeb: false,
    locked: false,
    loading: false,
    hasActiveSource: true,
    noBrowser: false,
    playerError: false,
  };

  it("跟随播放器控制栏显隐，播放控制栏超时隐藏时按钮也隐藏", () => {
    expect(resolvePlayerBackVisible(base)).toBe(true);
    expect(resolvePlayerBackVisible({ ...base, controlsShown: false })).toBe(false);
    // 再次轻点视频呼出控制栏 -> 按钮恢复显示
    expect(resolvePlayerBackVisible({ ...base, controlsShown: true })).toBe(true);
  });

  it("暂停时即使控制栏状态异常也保持可见可点", () => {
    expect(
      resolvePlayerBackVisible({ ...base, playing: false, controlsShown: false }),
    ).toBe(true);
  });

  it("进入原生全屏或网页全屏时隐藏，让位全屏控件", () => {
    expect(resolvePlayerBackVisible({ ...base, fullscreen: true })).toBe(false);
    expect(resolvePlayerBackVisible({ ...base, fullscreenWeb: true })).toBe(false);
    expect(resolvePlayerBackVisible({ ...base, locked: true, controlsShown: false })).toBe(false);
  });

  it("兜底保护：加载中 / 无源 / 需外部播放器 / 报错时无视控制栏状态常显", () => {
    const hiddenState = { ...base, controlsShown: false, playing: true };
    expect(resolvePlayerBackVisible({ ...hiddenState, loading: true })).toBe(true);
    expect(resolvePlayerBackVisible({ ...hiddenState, hasActiveSource: false })).toBe(true);
    expect(resolvePlayerBackVisible({ ...hiddenState, noBrowser: true })).toBe(true);
    expect(resolvePlayerBackVisible({ ...hiddenState, playerError: true })).toBe(true);
  });

  it("锁定态最高优先级：轻点画面呼出控制栏、加载或报错兜底时返回钮都不出现，解锁后立即恢复", () => {
    for (const overrides of [
      { locked: true, controlsShown: true, playing: true },
      { locked: true, controlsShown: false, playing: true },
      { locked: true, controlsShown: true, playing: false },
      { locked: true, loading: true },
      { locked: true, hasActiveSource: false },
      { locked: true, noBrowser: true },
      { locked: true, playerError: true },
      { locked: true, fullscreen: true },
      { locked: true, fullscreenWeb: true },
    ]) {
      expect(
        resolvePlayerBackVisible({ ...base, ...overrides }),
        JSON.stringify(overrides),
      ).toBe(false);
    }
    // 解锁后立刻恢复原有联动：控制栏收起时隐藏，呼出时显示
    expect(
      resolvePlayerBackVisible({ ...base, locked: false, controlsShown: false }),
    ).toBe(false);
    expect(
      resolvePlayerBackVisible({ ...base, locked: false, controlsShown: true }),
    ).toBe(true);
  });
});

describe("播放器锁定态底栏彻底隐藏样式契约", () => {
  const playerSource = readSource("components/Anime/Player/Player.vue");
  const styleSource = playerSource.slice(playerSource.indexOf("<style>"));

  it("自定义底栏 padding / 渐变只在未锁定态生效，不覆盖 Artplayer 原生 .art-lock 隐藏规则", () => {
    expect(styleSource).toMatch(
      /\.art-video-player:not\(\.art-lock\)\s*>\s*\.art-bottom\s*\{[^}]*padding-bottom:\s*10px\s*!important;[^}]*background-image:\s*linear-gradient\(#0000,\s*#0006,\s*#0008\)\s*!important;/s,
    );
    // 不允许存在无条件给 .art-bottom 加 padding-bottom / background-image !important 的规则
    expect(styleSource).not.toMatch(
      /\.art-video-player\s*>\s*\.art-bottom\s*\{[^}]*(?:padding-bottom|background-image)[^}]*\}/s,
    );
  });

  it("锁定态整块隐藏 .art-bottom 与全部子元素（控制栏/进度条/迷你进度条/渐变）并禁用交互", () => {
    expect(styleSource).toMatch(
      /\.art-video-player\.art-lock\s*>\s*\.art-bottom\s*\{[^}]*display:\s*none\s*!important;[^}]*opacity:\s*0\s*!important;[^}]*visibility:\s*hidden\s*!important;[^}]*pointer-events:\s*none\s*!important;[^}]*padding:\s*0\s*!important;[^}]*background-image:\s*none\s*!important;/s,
    );
    expect(styleSource).toMatch(
      /\.art-video-player\.art-lock\s*>\s*\.art-bottom\s+\*\s*\{[^}]*opacity:\s*0\s*!important;[^}]*visibility:\s*hidden\s*!important;[^}]*pointer-events:\s*none\s*!important;/s,
    );
  });

  it("MobileBack 显隐绑定 lock 事件并读取 isLock 状态", () => {
    const mobileBack = readSource("components/Anime/Player/MobileBack.vue");
    expect(mobileBack).toContain('"lock"');
    expect(mobileBack).toContain("!!currentArt.isLock");
    expect(mobileBack).toContain("locked: locked.value");
  });

  it("MobileBack 隐藏态同时禁用内部返回按钮的指针事件（防止 NavBarBackButton 的 pointer-events-auto 穿透误触）", () => {
    const mobileBack = readSource("components/Anime/Player/MobileBack.vue");
    const backButton = readSource("components/NavBar/BackButton.vue");
    // 返回按钮需保留 pointer-events-auto 供 TopNav 的 pointer-events-none 顶栏使用
    expect(backButton).toContain("pointer-events-auto");
    // 隐藏态容器必须用更高优先级的后代选择器把内部按钮的 pointer-events 压回 none
    expect(mobileBack).toContain(
      "'pointer-events-none opacity-0 [&_button]:pointer-events-none'",
    );
  });
});

describe("认证流程页返回兜底", () => {
  it("登录页回首页，注册与找回密码回登录页", () => {
    expect(getAuthRouteFallback({ name: "auth-login", path: "/auth/login" })).toBe("/");
    expect(getAuthRouteFallback({ name: "auth-register", path: "/auth/register" })).toBe("/auth/login");
    expect(
      getAuthRouteFallback({ name: "auth-forgot-password", path: "/auth/forgot-password" }),
    ).toBe("/auth/login");
    // 路由名缺失时按 path 判断
    expect(getAuthRouteFallback({ path: "/auth/register?from=user" })).toBe("/auth/login");
    expect(getAuthRouteFallback({ path: "/auth/forgot-password" })).toBe("/auth/login");
    expect(getAuthRouteFallback({ path: "/auth/login" })).toBe("/");
  });
});


const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(webRoot, relativePath), "utf8");
}

describe("App 式系统返回键历史整理规则 replace vs push", () => {
  const primaryRoutes = [
    { name: "index", path: "/" },
    { name: "search-value", path: "/search" },
    { name: "anime-index", path: "/anime-index" },
    { name: "user", path: "/user" },
    { name: "admin", path: "/admin" },
  ];

  it("5 个一级页（含管理后台）互切统一 replace，连续切换不增加 history.length", () => {
    for (const from of primaryRoutes) {
      for (const to of primaryRoutes) {
        if (from.name === to.name) continue;
        expect(resolveNavigationMode(from, to)).toBe("replace");
      }
    }
    // 仅按 path 判定（name 缺失）同样生效
    expect(resolveNavigationMode({ path: "/" }, { path: "/search/xx" })).toBe("replace");
    expect(resolveNavigationMode({ path: "/user" }, { path: "/anime-index" })).toBe("replace");
    expect(resolveNavigationMode({ path: "/" }, { path: "/admin" })).toBe("replace");
    expect(resolveNavigationMode({ path: "/admin/vote" }, { path: "/user" })).toBe("replace");
  });

  it("管理后台是一级界面：从任一一级页进入后台以及后台切回其他一级页均为 replace", () => {
    for (const from of primaryRoutes) {
      expect(resolveNavigationMode(from, { name: "admin", path: "/admin" })).toBe("replace");
      expect(resolveNavigationMode(from, { name: "admin", path: "" })).toBe("replace");
      expect(resolveNavigationMode(from, { path: "/admin" })).toBe("replace");
    }
    for (const to of primaryRoutes) {
      if (to.name === "admin") continue;
      expect(resolveNavigationMode({ name: "admin-vote", path: "/admin/vote" }, to)).toBe("replace");
      expect(resolveNavigationMode({ name: "admin", path: "/admin" }, to)).toBe("replace");
    }
  });

  it("后台侧栏 / 抽屉内互切统一 replace，可随时切回任意一级页", () => {
    expect(resolveNavigationMode({ name: "admin", path: "/admin" }, { name: "admin-vote", path: "/admin/vote" })).toBe("replace");
    expect(resolveNavigationMode({ name: "admin-vote", path: "/admin/vote" }, { name: "admin-anime", path: "/admin/anime" })).toBe("replace");
    expect(resolveNavigationMode({ path: "/admin/vote" }, { path: "/admin/drive" })).toBe("replace");
    expect(resolveNavigationMode({ name: "admin-vote", path: "/admin/vote" }, { name: "admin" })).toBe("replace");
  });

  it("个人资料子页互切 replace，从 /user 进入子页仍为 push", () => {
    const info = [
      { name: "user-info-avatar", path: "/user/info/avatar" },
      { name: "user-info-name", path: "/user/info/name" },
      { name: "user-info-email", path: "/user/info/email" },
      { name: "user-info-password", path: "/user/info/password" },
    ];
    for (const from of info) {
      expect(isUserInfoRoute(from)).toBe(true);
      for (const to of info) {
        if (from.path === to.path) continue;
        expect(resolveNavigationMode(from, to)).toBe("replace");
      }
      expect(resolveNavigationMode({ name: "user", path: "/user" }, from)).toBe("push");
      expect(resolveNavigationMode(from, { name: "user", path: "/user" })).toBe("push");
    }
    expect(isUserInfoRoute({ path: "/user/info/name" })).toBe(true);
    expect(isUserInfoRoute({ path: "/user/invite" })).toBe(false);
    expect(isUserInfoRoute({ path: "/user" })).toBe(false);
  });

  it("其余跨层级导航保持 push", () => {
    expect(resolveNavigationMode({ name: "index", path: "/" }, { name: "help", path: "/help" })).toBe("push");
    expect(resolveNavigationMode({ name: "user", path: "/user" }, { name: "user-invite", path: "/user/invite" })).toBe("push");
    expect(resolveNavigationMode({ name: "help", path: "/help" }, { name: "about-update", path: "/about/update" })).toBe("push");
    expect(resolveNavigationMode({ name: "admin-vote", path: "/admin/vote" }, { name: "help", path: "/help" })).toBe("push");
    expect(resolveNavigationMode({ name: "admin-vote", path: "/admin/vote" }, { name: "user-info-name", path: "/user/info/name" })).toBe("push");
    expect(resolveNavigationMode({ name: "help", path: "/help" }, { name: "admin", path: "/admin" })).toBe("push");
  });

  it("源码契约：底栏 / 后台侧栏与快捷入口 / 资料菜单落地统一规则，播放页切集坚持 replace", () => {
    expect(readSource("components/NavBar/Icon.vue")).toContain('resolveNavigationMode(route, { name: props.name, path: "" })');
    expect(readSource("components/NavBar/Icon.vue")).toContain(':replace="replaceHistory"');
    expect(readSource("components/Admin/Sidebar.vue")).toContain("resolveNavigationMode(route, target)");
    expect(readSource("components/Admin/Sidebar.vue")).toContain("router.replace(target)");
    expect(readSource("pages/admin/index.vue")).toContain("resolveNavigationMode(route, target)");
    expect(readSource("pages/admin/index.vue")).toContain("goAdminPage(");
    expect(readSource("layouts/user-info.vue")).toContain("resolveNavigationMode(route, target)");
    expect(readSource("layouts/user-info.vue")).toContain("router.replace(target)");

    const animePage = readSource("pages/anime/[[la]].vue");
    expect(animePage).toContain("router.replace({");
    expect(animePage).toContain("episode: anime.fileData.activeEpisode");
    expect(animePage).not.toContain("router.push");

    // 后台顶栏返回与浏览器 back 一致：有站内上一页正常退回，直达链接兜底回 /admin
    expect(
      resolveBackAction({
        historyBack: "/user",
        fallback: "/admin",
        currentPath: "/admin/vote",
      }),
    ).toEqual({ type: "back" });
    expect(
      resolveBackAction({
        historyBack: null,
        fallback: "/admin",
        currentPath: "/admin/vote",
      }),
    ).toEqual({ type: "replace", to: "/admin" });
    const adminLayout = readSource("layouts/admin.vue");
    expect(adminLayout).not.toContain(':always-fallback="route.name !== \'admin\'"');
    expect(adminLayout).toContain(':show-back="false"');
    expect(adminLayout).not.toContain("fallback=");
  });
});

describe("一级底栏按住横向拖动：轨道几何、跟手位移与目标槽位纯函数", () => {
  const widths = [
    { viewport: 360, container: 328 },
    { viewport: 375, container: 343 },
    { viewport: 520, container: 440 },
  ];

  it("6px 阈值且横向位移占主导才进入拖动，避免误触纵向滚动", () => {
    expect(TAB_DRAG_THRESHOLD_PX).toBe(6);
    expect(shouldBeginTabDrag(0, 0)).toBe(false);
    expect(shouldBeginTabDrag(5, 0)).toBe(false);
    expect(shouldBeginTabDrag(6, 0)).toBe(false);
    expect(shouldBeginTabDrag(7, 0)).toBe(true);
    expect(shouldBeginTabDrag(-8, 2)).toBe(true);
    expect(shouldBeginTabDrag(7, 10)).toBe(false);
    expect(shouldBeginTabDrag(10, 10)).toBe(false);
  });

  it("360 / 375 / 520 宽度下 4 项与 5 项轨道槽宽与最大位移精确对齐", () => {
    for (const { container } of widths) {
      for (const count of [4, 5]) {
        const track = computeTabDragTrack(container, count, 6);
        const expectedSlot = (container - 12) / count;
        expect(track.slotWidth).toBeCloseTo(expectedSlot, 8);
        expect(track.innerWidth).toBeCloseTo(container - 12, 8);
        expect(track.maxOffsetPx).toBeCloseTo(expectedSlot * (count - 1), 8);
        // 与既有百分比胶囊几何严格一致：位移相对内缩起点，最后一格左缘 + 槽宽 = 内轨道右缘
        const metrics = computePillSlotMetrics(container, count, count - 1, 6);
        expect(track.maxOffsetPx + track.insetPx).toBeCloseTo(metrics.leftPx, 8);
        expect(track.maxOffsetPx + track.insetPx + track.slotWidth).toBeCloseTo(
          container - 6,
          8,
        );
      }
    }
    expect(computeTabDragTrack(343, 4, 6).slotWidth).toBeCloseTo(82.75, 8);
    expect(computeTabDragTrack(343, 5, 6).slotWidth).toBeCloseTo(66.2, 8);
    expect(computeTabDragTrack(328, 4, 6).slotWidth).toBeCloseTo(79, 8);
    expect(computeTabDragTrack(328, 5, 6).slotWidth).toBeCloseTo(63.2, 8);
    expect(computeTabDragTrack(440, 4, 6).slotWidth).toBeCloseTo(107, 8);
    expect(computeTabDragTrack(440, 5, 6).slotWidth).toBeCloseTo(85.6, 8);
  });

  it("拖动 1:1 跟手并严格夹紧在轨道左右边界内", () => {
    const container = 343;
    const slot4 = computeTabDragTrack(container, 4, 6).slotWidth;
    const slot5 = computeTabDragTrack(container, 5, 6).slotWidth;

    const firstLeft = resolveTabDragOffset(0, -120, container, 4, 6);
    expect(firstLeft.offsetPx).toBe(0);

    const firstMiddle = resolveTabDragOffset(0, 40, container, 4, 6);
    expect(firstMiddle.offsetPx).toBeCloseTo(40, 8);
    expect(firstMiddle.startOffsetPx).toBe(0);

    const lastRight = resolveTabDragOffset(3, 400, container, 4, 6);
    expect(lastRight.offsetPx).toBeCloseTo(slot4 * 3, 8);

    const middleDrag = resolveTabDragOffset(1, 35, container, 5, 6);
    expect(middleDrag.startOffsetPx).toBeCloseTo(slot5, 8);
    expect(middleDrag.offsetPx).toBeCloseTo(slot5 + 35, 8);
  });

  it("主页拖到搜索/我的精准命中目标 Tab；管理员 5 项同样精确", () => {
    const container = 343;
    const slot4 = computeTabDragTrack(container, 4, 6).slotWidth;
    const slot5 = computeTabDragTrack(container, 5, 6).slotWidth;

    // 4 项：主页(0) -> 搜索(1) / 我的(3)
    expect(
      resolveTabDragTarget(0, slot4 * 0.6, container, 4, 6).targetIndex,
    ).toBe(1);
    expect(
      resolveTabDragTarget(0, slot4 * 1.49, container, 4, 6).targetIndex,
    ).toBe(1);
    expect(
      resolveTabDragTarget(0, slot4 * 1.5, container, 4, 6).targetIndex,
    ).toBe(2);
    expect(
      resolveTabDragTarget(0, slot4 * 2.6, container, 4, 6).targetIndex,
    ).toBe(3);
    expect(
      resolveTabDragTarget(0, slot4 * 10, container, 4, 6).targetIndex,
    ).toBe(3);

    // 5 项：主页(0) -> 我的(3) / 后台(4)，并向左拖回 0 也不越界
    expect(
      resolveTabDragTarget(0, slot5 * 2.6, container, 5, 6).targetIndex,
    ).toBe(3);
    expect(
      resolveTabDragTarget(0, slot5 * 4, container, 5, 6).targetIndex,
    ).toBe(4);
    expect(
      resolveTabDragTarget(3, -slot5 * 1.6, container, 5, 6).targetIndex,
    ).toBe(1);
    expect(
      resolveTabDragTarget(4, -slot5 * 99, container, 5, 6).targetIndex,
    ).toBe(0);

    // 同一像素位移在 4 项/5 项下因槽宽不同命中不同槽位，证明按实时项数计算
    const dragPx = slot4 * 3;
    expect(resolveTabDragTarget(0, dragPx, container, 4, 6).targetIndex).toBe(3);
    expect(resolveTabDragTarget(0, dragPx, container, 5, 6).targetIndex).toBe(4);
  });

  it("偏移不在槽位中心附近时四舍五入回退到最近槽位，且非法输入安全兜底", () => {
    const container = 375;
    const slot = computeTabDragTrack(container, 4, 6).slotWidth;
    expect(computeTabIndexFromOffset(0, container, 4, 6)).toBe(0);
    expect(computeTabIndexFromOffset(slot * 0.49, container, 4, 6)).toBe(0);
    expect(computeTabIndexFromOffset(slot * 0.51, container, 4, 6)).toBe(1);
    expect(computeTabIndexFromOffset(99999, container, 4, 6)).toBe(3);
    expect(computeTabIndexFromOffset(-99999, container, 4, 6)).toBe(0);
    expect(computeTabIndexFromOffset(Number.NaN, container, 4, 6)).toBe(0);

    const empty = computeTabDragTrack(0, 4, 6);
    expect(empty.slotWidth).toBe(0);
    expect(empty.maxOffsetPx).toBe(0);
    expect(computeTabIndexFromOffset(50, 0, 4, 6)).toBe(0);
    expect(resolveTabDragTarget(99, -50, 0, 4, 6).targetIndex).toBe(0);
  });
});

describe("悬浮顶栏透明渐变、公共返回按钮与登录页复用源码契约", () => {
  it("公共 BackButton 统一 40px 圆钮、磨砂变体、无障碍标签与安全返回", () => {
    const backButton = readSource("components/NavBar/BackButton.vue");
    expect(backButton).toContain(
      'class="nav-back-btn grid h-10 w-10 shrink-0 place-items-center rounded-pill pointer-events-auto"',
    );
    expect(backButton).toContain('variant === \'overlay\'');
    expect(backButton).toContain("glass-player-back-btn");
    expect(backButton).toContain("glass-circle-btn");
    expect(backButton).toContain('aria-label="ariaLabel"');
    expect(backButton).toContain('ariaLabel: "返回"');
    expect(backButton).toContain("useSafeBack");
    expect(backButton).toContain("safeBack(props.fallback, props.alwaysFallback)");
    expect(backButton).toContain("material-symbols:chevron-left");
    expect(backButton).toContain('@click.stop="handleBack"');
    expect(backButton).not.toContain("<style");
  });

  it("TopNav 删除不透明硬底条与 backdrop-blur，改为透明容器 + 向下淡出渐变 + 18–20px/600 标题", () => {
    const topNav = readSource("components/NavBar/TopNav.vue");
    expect(topNav).not.toContain("page-header-bg");
    expect(topNav).not.toContain("backdrop-blur");
    expect(topNav).not.toContain("bg-white/85");
    expect(topNav).not.toContain("isScrolled");
    expect(topNav).not.toContain("<button");
    expect(topNav).toContain("nav-page-header pointer-events-none");
    expect(topNav).toContain('class="nav-page-header-fade"');
    expect(topNav).toContain("<NavBarBackButton");
    expect(topNav).toContain('variant="surface"');
    expect(topNav).toContain('v-if="title"');
    expect(topNav).toContain("text-[18px]");
    expect(topNav).toContain("sm:text-[19px]");
    expect(topNav).toContain("lg:text-[20px]");
    expect(topNav).toContain("font-semibold");
    expect(topNav).not.toContain("text-[22px]");
    expect(topNav).not.toContain("font-bold");
    expect(topNav).toContain("v-if=\"$slots.trailing\"");
    expect(topNav).toContain('class="pointer-events-auto flex shrink-0 items-center gap-2"');
    expect(topNav).toContain('v-if="showBack"');
    expect(topNav).toContain("showBack?: boolean");
    expect(topNav).toContain("showBack: true");
  });

  it("surface.css 顶层渐变多段 alpha 平滑衰减且无整条模糊；底栏支持 touch-action 与拖动去延迟", () => {
    const css = readSource("assets/css/surface.css");
    const fadeMatch = css.match(/\.nav-page-header-fade\s*\{([\s\S]*?)\}/);
    expect(fadeMatch).toBeTruthy();
    const fadeBlock = fadeMatch?.[1] ?? "";
    expect(fadeBlock).toContain("linear-gradient(");
    expect(fadeBlock).not.toContain("backdrop-filter");
    expect(fadeBlock).toContain("pointer-events: none");
    for (const stop of ["0%", "12%", "26%", "44%", "62%", "80%", "92%", "100%"]) {
      expect(fadeBlock).toContain(stop);
    }
    expect(fadeBlock).toContain("rgba(255, 255, 255, 0) 100%");

    const darkFade = css.match(/html\.dark \.nav-page-header-fade\s*\{([\s\S]*?)\}/);
    expect(darkFade).toBeTruthy();
    expect(darkFade?.[1]).toContain("#101014 0%");
    expect(darkFade?.[1]).toContain("rgba(16, 16, 20, 0) 100%");
    expect(darkFade?.[1]).not.toContain("backdrop-filter");

    const pillBlock = css.match(/\.mobile-tabbar-pill\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    expect(pillBlock).toContain("touch-action: pan-y");
    expect(css).toContain(".mobile-tabbar-indicator.is-dragging");
    expect(css).toContain("transition: none !important");
    expect(css).toContain(".mobile-tabbar-pill.is-dragging .mobile-tab-item:active");
    expect(css).toContain(".nav-page-title");
  });

  it("底栏用 Pointer Events 实现拖动预览、1:1 跟手、松手落位与点击抑制", () => {
    const navBar = readSource("components/NavBar/index.vue");
    for (const hook of [
      "@pointerdown=",
      "@pointermove=",
      "@pointerup=",
      "@pointercancel=",
      "@lostpointercapture=",
      "@click.capture=",
      "@dragstart.prevent",
    ]) {
      expect(navBar).toContain(hook);
    }
    expect(navBar).toContain("setPointerCapture");
    expect(navBar).toContain("releasePointerCapture");
    expect(navBar).toContain("resolveTabDragTarget(");
    expect(navBar).toContain("scale(1.04)");
    expect(navBar).toContain(":highlighted=");
    expect(navBar).toContain("armClickSuppression");
    expect(navBar).toContain('resolveNavigationMode(route, targetRoute) === "replace"');
    expect(navBar).toContain("router.replace(targetRoute)");
    expect(navBar).toContain("router.push(targetRoute)");
    expect(navBar).toContain("cancelDrag()");
    expect(navBar).toContain("event.target !== pillRef.value");
    expect(navBar).toContain("settlingIndex");

    const icon = readSource("components/NavBar/Icon.vue");
    expect(icon).toContain("highlighted?: boolean | null");
    expect(icon).toContain("isHighlighted = computed(() => props.highlighted ?? isActive.value)");
    expect(icon).toContain('draggable="false"');
    expect(icon).toContain(':aria-current="isActive ? \'page\' : undefined"');
  });

  it("登录布局直接复用 TopNav 无标题模式，不再手写第二套返回按钮", () => {
    const authLayout = readSource("layouts/auth.vue");
    expect(authLayout).toContain("<NavBarTopNav");
    expect(authLayout).toContain('title=""');
    expect(authLayout).toContain(':fallback="authBackFallback"');
    expect(authLayout).toContain("getAuthRouteFallback");
    expect(authLayout).toContain('data-width="auth"');
    expect(authLayout).not.toContain("inner-class");
    expect(authLayout).not.toContain("container mx-auto");
    expect(authLayout).not.toContain('class="lg:pl-[84px]"');
    expect(authLayout).not.toContain("<button");
    expect(authLayout).not.toContain("useSafeBack");
    expect(authLayout).not.toContain("glass-player-back-btn");
    expect(authLayout).not.toContain("auth-back-btn");
    expect(authLayout).not.toContain('aria-label="返回"');
    expect(authLayout).not.toContain("chevron-left");
  });

  it("播放页 MobileBack 复用公共 overlay 返回按钮，并保留控制栏显隐与冒泡隔离", () => {
    const mobileBack = readSource("components/Anime/Player/MobileBack.vue");
    expect(mobileBack).toContain("<NavBarBackButton");
    expect(mobileBack).toContain('variant="overlay"');
    expect(mobileBack).toContain(':fallback="fallback"');
    expect(mobileBack).toContain(':tabindex="visible ? 0 : -1"');
    expect(mobileBack).toContain(':aria-hidden="!visible"');
    expect(mobileBack).not.toContain("<button");
    expect(mobileBack).not.toContain("glass-player-back-btn");
    expect(mobileBack).not.toContain("useSafeBack");
    expect(mobileBack).toContain("resolvePlayerBackVisible");
    expect(mobileBack).toContain("@click.stop");
    expect(mobileBack).toContain("@pointerdown.stop");
    expect(mobileBack).toContain("@touchstart.stop");
    expect(mobileBack).toContain("floating");
    expect(mobileBack).toContain('top-[calc(12px+env(safe-area-inset-top,0px))]');
  });

  it("全站返回圆钮实现唯一收敛到 BackButton.vue", () => {
    const files = [
      "components/NavBar/TopNav.vue",
      "components/NavBar/BackButton.vue",
      "components/Anime/Player/MobileBack.vue",
      "layouts/auth.vue",
    ];
    const handWritten = files.filter(
      (file) => file !== "components/NavBar/BackButton.vue" && /aria-label="返回"/.test(readSource(file)),
    );
    expect(handWritten).toEqual([]);
  });
});

describe("全站单一滚动架构与后台一级页透明顶栏源码契约", () => {
  const layoutFiles = [
    "layouts/default.vue",
    "layouts/admin.vue",
    "layouts/user-info.vue",
    "layouts/auth.vue",
  ];

  it("根节点锁定 100dvh（回退 100vh）且禁用原生滚动与滚动链", () => {
    const css = readSource("assets/css/surface.css");
    expect(css).toMatch(/html\s*\{[^}]*height:\s*100vh;[^}]*height:\s*100dvh;/s);
    expect(css).toMatch(/html\s*\{[^}]*overflow:\s*hidden;/s);
    expect(css).toMatch(/html\s*\{[^}]*overscroll-behavior:\s*none;/s);
    expect(css).toMatch(/body,\s*#__nuxt\s*\{[^}]*height:\s*100%;[^}]*overflow:\s*hidden;[^}]*overscroll-behavior:\s*none;/s);
    expect(css).toMatch(/\.app-viewport\s*\{[^}]*height:\s*100vh;[^}]*height:\s*100dvh;/s);
    expect(css).toMatch(/\.app-scroll-viewport\s*>\s*\.n-scrollbar-container\s*\{[^}]*overscroll-behavior:\s*none;/s);
  });

  it("4 套布局统一单一 NScrollbar 滚动，不再使用 h-screen / min-h-screen / 100vh", () => {
    for (const file of layoutFiles) {
      const source = readSource(file);
      expect(source, file).not.toMatch(/\bh-screen\b/);
      expect(source, file).not.toMatch(/\bmin-h-screen\b/);
      expect(source, file).not.toContain("100vh");
      expect(source, file).toContain("app-viewport");
      expect(source, file).toContain("<NScrollbar");
      expect(source, file).toContain("app-scroll-viewport");
      expect(source, file).toContain("app-viewport");
      expect(source.match(/<NScrollbar\b/g) ?? [], file).toHaveLength(1);
    }
    const css = readSource("assets/css/surface.css");
    expect(css).toContain(".page-pb-tabbar");
    expect(css).toContain(".page-pb-plain");
    expect(css).not.toContain(".mobile-pad-bottom-float");
    expect(css).not.toContain(".mobile-pad-bottom-none");
  });

  it("管理后台顶栏在唯一滚动容器内吸顶（透明渐变），由 ContainerPage 内置单层 TopNav 并保留统一底部留白", () => {
    const admin = readSource("layouts/admin.vue");
    const scrollIndex = admin.indexOf("<NScrollbar");
    const containerIndex = admin.indexOf("<ContainerPage");
    expect(scrollIndex).toBeGreaterThan(-1);
    expect(containerIndex).toBeGreaterThan(scrollIndex);
    // 顶栏吸顶唯一归属 TopNav 内部，布局不再手写第二层 sticky 壳
    expect(admin).not.toContain('class="sticky top-0 z-20"');
    expect(admin).toContain('width="admin"');
    expect(admin).not.toContain(':sticky="false"');
    expect(admin).not.toContain("shrink-0");
    expect(admin).toContain(':show-back="false"');
    expect(admin).toContain('aria-label="打开后台菜单"');
    expect(admin).toContain("glass-circle-btn");
    expect(admin).toContain("useCloseWatcher(");
    // 底部留白统一收归 ContainerPage，壳层不再手写 mobile-pad-bottom-*
    expect(admin).not.toContain("mobile-pad-bottom-");
    // 唯一主滚动容器内不再嵌套第二个纵向滚动壳
    expect(admin).not.toContain("overflow-y-auto");
    expect(admin.match(/<NScrollbar/g) ?? []).toHaveLength(1);
    // NLayout 自带的原生滚动壳必须锁定，避免出现第二套可滚动容器
    expect(admin).toContain("admin-layout-shell");
    expect(admin).toMatch(/\.admin-layout-shell\s*:deep\(\.n-layout-scroll-container\)[\s\S]*?overflow:\s*hidden\s*!important;/);
    expect(admin).toMatch(/\.admin-layout-shell\s*:deep\(\.n-layout-sider-scroll-container\)\s*\{[^}]*overflow:\s*hidden\s*!important;/s);
  });

  it("底栏在管理后台高亮第 5 项并支持拖动 replace 切回其他一级页", () => {
    const navBar = readSource("components/NavBar/index.vue");
    expect(navBar).toContain("isAdmin.value");
    expect(navBar).toContain('name: "admin"');
    expect(navBar).toContain("grid-cols-5");
    expect(navBar).toContain("shouldShowMobileTabBar(route)");
    expect(readSource("components/NavBar/Icon.vue")).toContain("5 个一级页（含管理后台）互切统一用 replace");
    const sidebar = readSource("components/Admin/Sidebar.vue");
    expect(sidebar).toContain('overflow-y-auto overscroll-contain');
  });

  it("个人资料双栏容器允许网格列收缩，内部横向标签条不会撑出页面横向溢出", () => {
    const split = readSource("components/Container/Page/LeftMenuRightContent.vue");
    expect(split).toMatch(/class="min-w-0 lg:col-span-1 xl:col-span-2/);
    expect(split).toMatch(/class="min-w-0 lg:col-span-2 xl:col-span-5"/);
  });
});
