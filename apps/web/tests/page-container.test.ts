import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "vue/compiler-sfc";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---- 最小结构类型（避免依赖未直接声明的 @vue/compiler-core 包导出） ----
interface AstProp {
  type: number;
  name?: string;
  value?: { content: string } | null;
  arg?: { content?: string } | null;
  exp?: { content?: string } | null;
}
interface AstNode {
  type: number; // 1 = ELEMENT, 2 = TEXT, 3 = COMMENT, 5 = INTERPOLATION ...
  tag?: string;
  props?: AstProp[];
  children?: AstNode[];
  content?: string;
  loc?: { start: { line: number } };
  styles?: Array<{ content: string }>;
}
interface Finding {
  rule: string;
  file: string;
  line: number;
  message: string;
}

const FLOATING_TAGS = new Set([
  "UniModal", "NModal", "NDrawer", "NDrawerContent", "NDialog",
  "Teleport", "NTeleport", "DevOnly",
]);
const TOPNAV_ALLOWED_FILES = new Set([
  "components/Container/Page/index.vue",
  "layouts/auth.vue",
]);

// 护栏白名单：必须为空，禁止通过加白名单绕过（测试内断言锁死）
const ALLOWLIST: Record<string, true> = {};

function camel(s: string): string {
  return s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}
function baseToken(token: string): string {
  const seg = token.split(":").pop() || "";
  return seg.replace(/^!/, "");
}
function isNarrowingMaxW(base: string): boolean {
  return base.startsWith("max-w-") && base !== "max-w-full" && base !== "max-w-none";
}
function lineOf(node: AstNode): number {
  return node.loc?.start.line ?? 0;
}
function isSlotTemplate(node: AstNode): boolean {
  return node.tag === "template" && (node.props || []).some((p) => p.type === 7 && p.name === "slot");
}
function isPlainTemplate(node: AstNode): boolean {
  return node.tag === "template" && !isSlotTemplate(node);
}

function staticOrLiteralStrings(node: AstNode, propName: string): string[] {
  const out: string[] = [];
  for (const p of node.props || []) {
    if (p.type === 6 && p.name && camel(p.name) === camel(propName) && p.value) {
      out.push(p.value.content);
    } else if (
      p.type === 7 && p.name === "bind" && p.arg?.content &&
      camel(p.arg.content) === camel(propName) && p.exp?.content
    ) {
      // 提取三元/数组/对象写法里的字符串字面量，防止 ':class="ok ? \'px-4\' : \'\'"' 绕过
      for (const m of p.exp.content.matchAll(/["'`]([^"'`]*)["'`]/g)) {
        if (m[1]) out.push(m[1]);
      }
    }
  }
  return out;
}

function classTokensOf(node: AstNode): string[] {
  return staticOrLiteralStrings(node, "class")
    .flatMap((s) => s.split(/\s+/))
    .filter(Boolean);
}
function hasProp(node: AstNode, propName: string): boolean {
  return (node.props || []).some(
    (p) =>
      (p.type === 6 && p.name && camel(p.name) === camel(propName)) ||
      (p.type === 7 && p.name === "bind" && p.arg?.content && camel(p.arg.content) === camel(propName)),
  );
}

/** 收集页面流中的直接子元素：解开 <template v-if>，跳过命名插槽 <template #xxx> */
function collectFlowChildren(node: AstNode): AstNode[] {
  const out: AstNode[] = [];
  for (const ch of node.children || []) {
    if (ch.type !== 1) continue; // 忽略注释、纯文本、插值节点
    if (isSlotTemplate(ch)) continue;
    if (isPlainTemplate(ch)) {
      out.push(...collectFlowChildren(ch));
    } else {
      out.push(ch);
    }
  }
  return out;
}

function visitElements(node: AstNode, fn: (el: AstNode) => void): void {
  // 注意：descriptor.template.ast 根节点是 ROOT（type === 0），只有元素节点才是 type === 1；
  // 必须递归遍历 ROOT 与元素的 children，绝不能在根节点因 type !== 1 提前 return（否则整棵模板静默漏扫）。
  if (node.type === 1) fn(node);
  for (const ch of node.children || []) {
    visitElements(ch, fn);
  }
}

function layoutOf(source: string): string {
  const m = source.match(/\blayout:\s*["']([^"']+)["']/);
  return m?.[1] ?? "default";
}

/** 纯函数扫描入口（可直接喂内存字符串做 meta-test） */
export function scanSource(relFile: string, source: string): Finding[] {
  if (ALLOWLIST[relFile]) return [];
  const findings: Finding[] = [];
  const push = (rule: string, node: AstNode | number, message: string) => {
    findings.push({
      rule,
      file: relFile,
      line: typeof node === "number" ? node : lineOf(node),
      message,
    });
  };

  const { descriptor } = parse(source);
  const ast = descriptor.template?.ast as unknown as AstNode | undefined;
  if (!ast) return findings;
  const layout = layoutOf(source);
  const rel = relFile.replace(/\\/g, "/");
  const isPage = rel.startsWith("pages/");
  const isContainerPageComp = rel === "components/Container/Page/index.vue";

  // PC-001：全站任何组件禁止 Tailwind 裸 container 类（class/:class 与 inner-class 字符串都查，杜绝通过字符串 prop 注入 container）
  visitElements(ast, (el) => {
    const allClassTokens = classTokensOf(el).concat(staticOrLiteralStrings(el, "innerClass").flatMap((s) => s.split(/\s+/)).filter(Boolean));
    for (const t of allClassTokens) {
      if (baseToken(t) === "container") {
        push("PC-001", el, `禁止使用 Tailwind container 阶梯类（token: "${t}"），页面容器请用 <ContainerPage> 或共享 .page-track`);
      }
    }
    if (hasProp(el, "innerClass")) {
      push("PC-002", el, "禁止给组件传 inner-class/innerClass（字符串覆写边距是漂移根源）");
    }
    if (el.tag === "ContainerPageMobileFull") {
      push("PC-002", el, "ContainerPageMobileFull 已废弃删除，请统一使用 <ContainerPage width=\"...\">");
    }
    if (el.tag === "ContainerPage") {
      if (hasProp(el, "bodyClass")) push("PC-002", el, "<ContainerPage> 禁止 body-class 覆写，顶/底/水平留白由容器统一接管");
      // hasProp(el, "class") 同时覆盖静态 class 与动态 :class
      if (isPage && layout === "default" && hasProp(el, "class")) push("PC-003", el, "页面根 <ContainerPage> 禁止直接写 class/:class 边距覆写，请使用 width / bottom props");
    }
    if (el.tag === "NavBarTopNav" && !TOPNAV_ALLOWED_FILES.has(rel)) {
      push("PC-002", el, `<NavBarTopNav> 只能由 ContainerPage 内置（或 auth.vue）渲染；页面请通过 title/fallback/#trailing 声明顶栏（当前文件 ${rel}）`);
    }
  });

  if (isContainerPageComp) return findings; // 组件自身内部使用共享类即可，不做页面归属断言

  if (isPage) {
    // PC-003：布局容器归属契约
    const rootEls = collectFlowChildren(ast);
    if (layout === "default") {
      const roots = rootEls;
      if (roots.length !== 1 || roots[0]?.tag !== "ContainerPage") {
        push("PC-003", roots[0] ?? 1, `default 布局页面的根必须是唯一的 <ContainerPage>，不能裸写 div 容器（当前根数 ${roots.length}）`);
      }
    } else if (layout === "admin" || layout === "user-info") {
      visitElements(ast, (el) => {
        if (el.tag === "ContainerPage") {
          push("PC-003", el, `layout="${layout}" 的页面容器由布局统一持有，子页面禁止再套 <ContainerPage>`);
        }
      });
      const root = rootEls[0];
      if (root) {
        for (const t of classTokensOf(root)) {
          const b = baseToken(t);
          if (/^(px|pt|pb|p)-/.test(b) || isNarrowingMaxW(b)) {
            push("PC-003", root, `嵌入布局子页根元素禁止写壳层边距/限宽类 "${t}"（容器由布局提供）`);
          }
        }
      }
    } else if (layout === "auth") {
      const root = rootEls[0];
      if (root) {
        for (const t of classTokensOf(root)) {
          const b = baseToken(t);
          if (b.startsWith("px-") || b.startsWith("p-") || baseToken(b) === "container" || isNarrowingMaxW(b)) {
            push("PC-003", root, `auth 子页根元素禁止写宽度/内边距类 "${t}"（容器由 auth.vue 布局提供）`);
          }
        }
      }
    }

    // PC-004：首层直接 flow 子块禁止散装水平 padding 与二次 max-w 收窄
    let containerRoots: AstNode[] = [];
    if (layout === "default" && rootEls.length === 1 && rootEls[0]?.tag === "ContainerPage") {
      containerRoots = collectFlowChildren(rootEls[0]);
    } else if (layout === "admin") {
      containerRoots = rootEls.flatMap((r) => collectFlowChildren(r));
    }
    for (const child of containerRoots) {
      if (FLOATING_TAGS.has(child.tag || "")) continue;
      const toks = classTokensOf(child);
      const isPositioned = toks.some((t) => {
        const b = baseToken(t);
        return b === "fixed" || b === "absolute";
      });
      const hasBleedOrDock = toks.some((t) => /^(page-dock|page-bleed-x|page-bleed-media)$/.test(baseToken(t)));
      if (isPositioned || hasBleedOrDock) continue;
      for (const t of toks) {
        const b = baseToken(t);
        if (b.startsWith("px-") || isNarrowingMaxW(b)) {
          push("PC-004", child, `首层内容块禁止写 "${t}" 补/改横向内边距或二次限宽（窄页用 width="narrow"，出血用 page-bleed-*，吸底用 page-dock）`);
        }
      }
    }

    // PC-005：user-info 子页首块顶 margin 一致性（防同一常驻 NCard 内切换 Tab 上下跳动）
    if (layout === "user-info" && rootEls.length > 0) {
      const firstInner = collectFlowChildren(rootEls[0])[0];
      if (firstInner) {
        for (const t of classTokensOf(firstInner)) {
          const b = baseToken(t);
          if (b.startsWith("mt-") || b.startsWith("my-")) {
            push("PC-005", firstInner, `资料子页首个内容块禁止写顶部 margin "${t}"（会导致切换资料 Tab 时内容上下跳动）`);
          }
        }
      }
    }
  }

  // PC-006：页面与布局的 <style> 禁止篡改公共壳或恢复 .container / !important 轨道（限定页面/布局范围，避免无关子组件内部局部样式被误伤）
  if (isPage || rel.startsWith("layouts/")) {
    for (const st of descriptor.styles || []) {
      const css = st.content;
      if (/\.container\b/.test(css)) push("PC-006", 1, "<style> 中禁止自定义 .container 规则");
      if (/grid-template-columns\s*:[^;]*!important/.test(css)) {
        push("PC-006", 1, "<style> 中禁止用 !important 覆写 grid-template-columns（请用标准分栏或响应式类）");
      }
      if (/\.(page-measure|page-track|page-pad|nav-page-header)\b|page-pb-/.test(css)) {
        push("PC-006", 1, "页面/布局 <style> 禁止覆写公共容器骨架类（.page-measure/.page-track/.page-pad/.nav-page-header/page-pb-*）");
      }
    }
  }

  return findings;
}

function walkVueFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name === ".nuxt" || entry.name === ".output") return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkVueFiles(full);
    return entry.name.endsWith(".vue") ? [full] : [];
  });
}

function readWeb(rel: string): string {
  return fs.readFileSync(path.join(webRoot, rel), "utf8");
}

describe("页面容器与边距统一护栏", () => {
  it("ALLOWLIST 白名单恒为空（禁止靠加白名单绕过护栏）", () => {
    expect(ALLOWLIST).toEqual({});
  });

  it("全站 .vue 源码契约：禁止 container、MobileFull、body-class、inner-class 与散装首层容器边距", () => {
    const files = walkVueFiles(path.join(webRoot, "components"))
      .concat(walkVueFiles(path.join(webRoot, "layouts")), walkVueFiles(path.join(webRoot, "pages")));
    const all: Finding[] = [];
    for (const abs of files) {
      const rel = path.relative(webRoot, abs).replace(/\\/g, "/");
      all.push(...scanSource(rel, fs.readFileSync(abs, "utf8")));
    }
    expect(all, all.map((f) => `${f.file}:${f.line} [${f.rule}] ${f.message}`).join("\n")).toEqual([]);
  });

  it("PC-007：顶栏铺满右侧内容区全宽只留 --page-px；正文 default/narrow 在内容区水平对称居中，CSS token 单点维护且深浅不分叉", () => {
    const cp = readWeb("components/Container/Page/index.vue");
    const nav = readWeb("components/NavBar/TopNav.vue");
    for (const cls of ["page-pad", "page-track", "page-measure"]) {
      expect(cp, `ContainerPage 缺少 ${cls}`).toContain(cls);
    }
    // 顶栏是 App 窗口框架：只有 .page-pad 全宽，不套正文轨道/测量盒（内行 w-full 铺满内容区）
    expect(nav).toMatch(/class="page-pad"/);
    expect(nav).not.toMatch(/class="[^"]*\bpage-track\b/);
    expect(nav).not.toMatch(/class="[^"]*\bpage-measure\b/);
    expect(nav).toMatch(/class="nav-page-header-row[^"]*w-full/);
    expect(cp).not.toContain("bodyClass");
    expect(nav).not.toContain("innerClass");

    const css = readWeb("assets/css/surface.css");
    for (const v of [
      "--page-max-default", "--page-max-narrow", "--page-max-admin", "--page-max-auth",
      "--page-max-w", "--page-narrow-max-w",
      "--page-px", "--page-pt-under-nav", "--page-pt-standalone",
      "--page-pb-tabbar", "--page-pb-plain", "--page-pb-dock",
    ]) {
      expect(css, `surface.css 缺少 token ${v}`).toContain(v);
    }
    const darkBlocks = [...css.matchAll(/html\.dark\s*\{([\s\S]*?)\}/g)].map((m) => m[1]).join("\n");
    expect(darkBlocks).not.toMatch(/--page-|--radius-/); // 深浅共用，禁止深色单独改档位
    // 对称居中契约：default 1280 与 narrow 960 各自成为居中轨道，measure 全局左右 auto；narrow 禁止再共享 1280 轨道靠左
    expect(css).toMatch(/\.page-shell\[data-width="default"\]\s*\{[^}]*--page-track-w:\s*var\(--page-max-default\)/s);
    expect(css).toMatch(/\.page-shell\[data-width="narrow"\]\s*\{[^}]*--page-track-w:\s*var\(--page-max-narrow\)/s);
    expect(css).not.toMatch(/\.page-shell\[data-width="narrow"\][\s\S]*?--page-track-w:\s*var\(--page-max-default\)/);
    expect(css).toMatch(/\.page-shell\[data-width="auth"\]\s*\{[^}]*--page-measure-w:\s*var\(--page-max-auth\)/s);
    expect(css).toMatch(/\.page-track\s*\{[^}]*margin-left:\s*auto;[^}]*margin-right:\s*auto;/s);
    expect(css).toMatch(/\.page-measure\s*\{[^}]*margin-left:\s*auto;[^}]*margin-right:\s*auto;/s);
    expect(css).not.toMatch(/\.page-measure\s*\{[^}]*margin-left:\s*0;/s);

    const defLayout = readWeb("layouts/default.vue");
    expect(defLayout).not.toContain("mobile-pad-bottom-"); // 壳层不再做底部 padding，防双重叠加
    const authLayout = readWeb("layouts/auth.vue");
    expect(authLayout).toContain("<NavBarTopNav");
    expect(authLayout).toContain('data-width="auth"');
    expect(fs.existsSync(path.join(webRoot, "components/Container/Page/MobileFull.vue"))).toBe(false);
  });

  it("管理后台侧栏断点提升至 xl(1280)：1024–1279 抽屉模式、>=1280 常驻侧栏且手机底栏不变", () => {
    const admin = readWeb("layouts/admin.vue");
    expect(admin).toContain("window.innerWidth < 1280");
    expect(admin).toContain(":width=\"240\"");
    expect(admin).toContain("full-bleed-drawer");
    expect(admin).toContain("xl:hidden");
    expect(admin).not.toMatch(/lg:hidden"\s+aria-label="打开后台菜单"/);
    expect(admin).toContain('aria-label="打开后台菜单"');
    // 手机端 5 项底栏与桌面左导航规则由 NavBar 负责，不在 admin 布局里加任何断点覆盖
    const navbar = readWeb("components/NavBar/index.vue");
    expect(navbar).toContain("lg:hidden");
    expect(navbar).toContain("hidden lg:flex");
    const sidebar = readWeb("components/Admin/Sidebar.vue");
    expect(sidebar).toContain("xl:hidden");
  });

  it("PC-006/几何数学：流体内容宽无阶梯跳变，default/narrow 在内容区水平对称居中，且中窄屏与顶栏 0px 齐平", () => {
    // 从 surface.css 真实解析 token 数值（不是测试里另抄一遍常量）
    const css = readWeb("assets/css/surface.css");
    const rootVars = [...css.matchAll(/:root\s*\{([\s\S]*?)\}/g)].map((m) => m[1]).join("\n");
    const pxNum = (txt: string, name: string) => {
      const m = txt.match(new RegExp(`${name}:\\s*([0-9.]+)px`));
      if (!m) throw new Error(`未在 CSS 中找到 ${name}`);
      return Number(m[1]);
    };
    const basePx = pxNum(rootVars, "--page-px");
    const mdBlock = css.match(/@media\s*\(min-width:\s*768px\)\s*\{\s*:root\s*\{([^}]*)\}/)?.[1] ?? "";
    const lgBlock = css.match(/@media\s*\(min-width:\s*1024px\)\s*\{\s*:root\s*\{([^}]*)\}/)?.[1] ?? "";
    const mdPx = pxNum(mdBlock, "--page-px");
    const lgPx = pxNum(lgBlock, "--page-px");
    const maxDefault = pxNum(rootVars, "--page-max-default");
    const maxNarrow = pxNum(rootVars, "--page-max-narrow");

    expect(basePx).toBe(16);
    expect(mdPx).toBe(24);
    expect(lgPx).toBe(32);
    expect(maxDefault).toBe(1280);
    expect(maxNarrow).toBe(960);
    expect(maxNarrow).toBeLessThan(maxDefault);

    const pxAt = (V: number) => (V < 768 ? basePx : V < 1024 ? mdPx : lgPx);
    // 镜像 default 布局 CSS 公式（S0 = lg:pl-[84px]）：page-pad 左右 px → 居中轨道 min(innerAvail, maxW) → measure 居中
    const measure = (V: number, kind: "default" | "narrow") => {
      const s0 = V >= 1024 ? 84 : 0;
      const avail = V - s0;
      const p = pxAt(V);
      const innerAvail = avail - 2 * p;
      const maxW = kind === "narrow" ? maxNarrow : maxDefault;
      const width = Math.min(innerAvail, maxW);
      const left = s0 + p + (innerAvail - width) / 2;
      const right = V - (left + width);
      return { left, width, leftGap: left - s0, rightGap: right, innerAvail, p, s0, maxW };
    };

    for (let V = 321; V <= 2560; V++) {
      for (const kind of ["default", "narrow"] as const) {
        const m = measure(V, kind);
        // 对称居中：内容区左右留白严格相等（任意宽度、任意档位，含断点处）
        expect(
          Math.abs(m.leftGap - m.rightGap),
          `${kind} 在 V=${V} 未对称居中：左留白=${m.leftGap} 右留白=${m.rightGap}`,
        ).toBeLessThanOrEqual(1e-9);
        // 内容区宽度不超过档位上限时（手机/平板/1024–1280 中宽）：正文左右缘与顶栏 .page-pad 边线 0px 齐平
        if (m.innerAvail <= m.maxW) {
          expect(m.left).toBeCloseTo(m.s0 + m.p, 9);
          expect(m.left + m.width).toBeCloseTo(V - m.p, 9);
        }
      }

      const prevD = measure(V - 1, "default");
      const curD = measure(V, "default");
      const prevN = measure(V - 1, "narrow");
      const curN = measure(V, "narrow");
      // 非 px 档位切换点处：内容宽随视口宽只增不减，且每 1px 视口最多增长 1px（无 .container 的台阶跳宽）
      if (V !== 768 && V !== 1024) {
        const dwD = curD.width - prevD.width;
        expect(dwD, `default 内容宽在 V=${V} 非断点跳变 dw=${dwD}`).toBeGreaterThanOrEqual(0);
        expect(dwD, `default 内容宽在 V=${V} 非断点暴涨 dw=${dwD}`).toBeLessThanOrEqual(1 + 1e-9);
        const dwN = curN.width - prevN.width;
        expect(dwN, `narrow 内容宽在 V=${V} 非断点跳变 dw=${dwN}`).toBeGreaterThanOrEqual(0);
        expect(dwN, `narrow 内容宽在 V=${V} 非断点暴涨 dw=${dwN}`).toBeLessThanOrEqual(1 + 1e-9);
        // 档位上限内内容宽不缩水（768/1024 因边距/侧栏断点允许台阶，其它宽度严格不回缩）
        expect(curD.width).toBeGreaterThanOrEqual(prevD.width - 1e-9);
        expect(curN.width).toBeGreaterThanOrEqual(prevN.width - 1e-9);
      }
      expect(curN.width).toBeLessThanOrEqual(curD.width + 1e-9);
    }

    // 关键锚点：1440 / 1920 下 default 1280 与 narrow 960 都在右侧内容区（x=84..V）严格对称居中
    const anchors = [
      { V: 1440, kind: "default", left: 122, width: 1280, gap: 38 },
      { V: 1440, kind: "narrow", left: 282, width: 960, gap: 198 },
      { V: 1920, kind: "default", left: 362, width: 1280, gap: 278 },
      { V: 1920, kind: "narrow", left: 522, width: 960, gap: 438 },
      { V: 1024, kind: "narrow", left: 116, width: 876, gap: 32 },
      { V: 1024, kind: "default", left: 116, width: 876, gap: 32 },
      { V: 375, kind: "default", left: 16, width: 343, gap: 16 },
      { V: 375, kind: "narrow", left: 16, width: 343, gap: 16 },
      { V: 767, kind: "default", left: 16, width: 735, gap: 16 },
      { V: 767, kind: "narrow", left: 16, width: 735, gap: 16 },
      { V: 768, kind: "default", left: 24, width: 720, gap: 24 },
      { V: 768, kind: "narrow", left: 24, width: 720, gap: 24 },
    ] as const;
    for (const a of anchors) {
      const m = measure(a.V, a.kind);
      expect(m.left, `${a.kind}@${a.V} left`).toBeCloseTo(a.left, 9);
      expect(m.width, `${a.kind}@${a.V} width`).toBeCloseTo(a.width, 9);
      expect(m.leftGap, `${a.kind}@${a.V} leftGap`).toBeCloseTo(a.gap, 9);
      expect(m.rightGap, `${a.kind}@${a.V} rightGap`).toBeCloseTo(a.gap, 9);
    }
  });

  it("PC-008：双栏 /help 使用 default 1280；narrow 仅保留单栏阅读/轻量表单与 user-info 布局", () => {
    const help = readWeb("pages/help.vue");
    expect(help).toMatch(/<ContainerPage\s+width="default"\s+title="使用帮助"/);
    expect(help).not.toContain('width="narrow"');
    expect(help).toContain("<ContainerPageLeftMenuRightContent>");

    const narrowFiles = walkVueFiles(path.join(webRoot, "pages"))
      .concat(walkVueFiles(path.join(webRoot, "layouts")))
      .filter((abs) => /<ContainerPage[^>]*\bwidth="narrow"/.test(fs.readFileSync(abs, "utf8")))
      .map((abs) => path.relative(webRoot, abs).replace(/\\/g, "/"))
      .sort();
    expect(narrowFiles).toEqual([
      "layouts/user-info.vue",
      "pages/about/update.vue",
      "pages/bangumi-wiki/character/[id].vue",
      "pages/bangumi-wiki/person/[id].vue",
      "pages/user/invite.vue",
    ]);
  });

  it("PC-009：双栏共享布局移动端纵向 gap 24、桌面列间距 lg 40 / xl 48", () => {
    const split = readWeb("components/Container/Page/LeftMenuRightContent.vue");
    expect(split).toContain(
      'class="grid gap-y-6 lg:grid-cols-3 lg:gap-x-10 xl:grid-cols-7 xl:gap-x-12"'
    );
    expect(split).toContain(
      'class="min-w-0 lg:col-span-1 xl:col-span-2 page-sticky-aside"'
    );
    expect(split).toContain('class="min-w-0 lg:col-span-2 xl:col-span-5"');
    expect(readWeb("components/Help/SponsorCard.vue")).toContain(
      'class="text-gray-600 dark:text-zinc-400 text-xs px-1.5 overflow-hidden"'
    );
  });

  it("元测试：检测器对典型违规样本必须报出对应规则码（防止规则被改松后假绿）", () => {
    const badDefault = `<template><ContainerPage body-class="p-6"><template #head><NavBarTopNav inner-class="px-4 container mx-auto" /></template><section class="px-4 max-w-3xl mx-auto" /></ContainerPage></template><script setup>definePageMeta({})</script>`;
    const f1 = scanSource("pages/fake-bad.vue", badDefault).map((f) => f.rule);
    expect(f1).toContain("PC-001");
    expect(f1).toContain("PC-002");
    expect(f1).toContain("PC-004");

    const badBypass = `<template><ContainerPage><template v-if="ok"><div :class="ok ? 'sm:px-6' : 'px-4'">x</div></template></ContainerPage></template>`;
    expect(scanSource("pages/fake-bypass.vue", badBypass).map((f) => f.rule)).toContain("PC-004");

    const badAdminTabs = `<template><div><NTabs class="px-3"><NTabPane name="a">x</NTabPane></NTabs></div></template><script setup>definePageMeta({ layout: "admin" })</script>`;
    expect(scanSource("pages/admin/fake.vue", badAdminTabs).map((f) => f.rule)).toContain("PC-004");

    const badUserInfoMt = `<template><div><section class="mt-5">hi</section></div></template><script setup>definePageMeta({ layout: "user-info" })</script>`;
    expect(scanSource("pages/user/info/fake.vue", badUserInfoMt).map((f) => f.rule)).toContain("PC-005");

    const badNestedContainer = `<template><div><ContainerPage><p>x</p></ContainerPage></div></template><script setup>definePageMeta({ layout: "admin" })</script>`;
    expect(scanSource("pages/admin/fake-nested.vue", badNestedContainer).map((f) => f.rule)).toContain("PC-003");

    const badStyleOverride = `<template><ContainerPage><div>x</div></ContainerPage></template><style>.page-measure { max-width: 800px; }</style>`;
    expect(scanSource("pages/fake-style.vue", badStyleOverride).map((f) => f.rule)).toContain("PC-006");
  });
});
