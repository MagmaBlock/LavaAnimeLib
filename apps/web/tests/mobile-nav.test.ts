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
  sanitizeInternalPath,
  shouldShowMobileTabBar,
} from "../utils/mobile-nav";

describe("一级 / 二级路由分级与底栏显隐", () => {
  it("仅四个一级 Tab 显示底部大胶囊栏", () => {
    const primaryCases = [
      { name: "index", path: "/" },
      { name: "search-value", path: "/search" },
      { name: "search-value", path: "/search/孤独摇滚" },
      { name: "anime-index", path: "/anime-index" },
      { name: "user", path: "/user" },
    ];
    for (const route of primaryCases) {
      expect(isPrimaryMobileRoute(route)).toBe(true);
      expect(shouldShowMobileTabBar(route)).toBe(true);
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
      { name: "admin", path: "/admin" },
      { name: "admin-vote", path: "/admin/vote" },
      { name: "admin-user", path: "/admin/user" },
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

    const tabsWithAdmin = [...MOBILE_PRIMARY_TAB_NAMES, "admin"];
    expect(computeActiveTabIndex(tabsWithAdmin, { name: "index", path: "/" })).toBe(0);
    expect(computeActiveTabIndex(tabsWithAdmin, { name: "user", path: "/user" })).toBe(3);
  });

  it("后台 16 个子页与个人信息 4 个子页都有明确顶栏标题", () => {
    expect(Object.keys(ADMIN_ROUTE_TITLES)).toHaveLength(16);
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
  ];

  it("一级底栏互切统一 replace，连续切换不增加 history.length", () => {
    for (const from of primaryRoutes) {
      for (const to of primaryRoutes) {
        if (from.name === to.name) continue;
        expect(resolveNavigationMode(from, to)).toBe("replace");
      }
    }
    // 仅按 path 判定（name 缺失）同样生效
    expect(resolveNavigationMode({ path: "/" }, { path: "/search/xx" })).toBe("replace");
    expect(resolveNavigationMode({ path: "/user" }, { path: "/anime-index" })).toBe("replace");
  });

  it("从一级页点管理员「后台」属于进入二级页，必须 push", () => {
    for (const from of primaryRoutes) {
      expect(resolveNavigationMode(from, { name: "admin", path: "/admin" })).toBe("push");
      expect(resolveNavigationMode(from, { name: "admin" })).toBe("push");
      expect(resolveNavigationMode(from, { path: "/admin" })).toBe("push");
    }
  });

  it("后台侧栏 / 抽屉内互切统一 replace，按一次返回键回到进入后台前的主站页", () => {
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
    expect(resolveNavigationMode({ name: "admin-vote", path: "/admin/vote" }, { name: "index", path: "/" })).toBe("push");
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
  });
});
