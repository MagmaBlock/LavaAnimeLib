import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(webRoot, relativePath), "utf8");
}

describe("弹幕播放器与设置面板源码契约", () => {
  const player = readSource("components/Anime/Player/Player.vue");
  const control = readSource("components/Anime/Danmaku/Control.vue");
  const panel = readSource("components/Anime/Danmaku/SettingsPanel.vue");

  it("手机竖屏非全屏底栏保留播放、下一集、音量/静音、时间、设置、画中画与单个全屏按钮，并加大左右内边距对齐页面", () => {
    expect(player).toContain("@media (max-width: 480px)");
    expect(player).toContain("@media (max-width: 360px)");
    expect(player).toMatch(
      /\.art-video-player:not\(\.art-fullscreen\):not\(\.art-fullscreen-web\) > \.art-bottom \{\s*padding-right: 12px !important;\s*padding-left: 12px !important;/,
    );
    expect(player).toMatch(
      /\.art-video-player:not\(\.art-fullscreen\):not\(\.art-fullscreen-web\) > \.art-bottom > \.art-controls \{\s*padding-right: 0 !important;\s*padding-left: 0 !important;/,
    );
    expect(player).toMatch(
      /@media \(max-width: 360px\) \{[\s\S]*?\.art-controls \.art-control \{\s*min-width: 32px;/,
    );
    expect(player).toMatch(
      /@media \(max-width: 360px\) \{[\s\S]*?\.art-controls \.art-control-time \{\s*padding: 0 2px !important;\s*font-size: 10px !important;/,
    );
    // 竖屏非全屏只隐藏字幕、弹幕插件中栏与重复全屏，保留 7 项核心控件
    const hideBlock = player.match(
      /\.art-video-player:not\(\.art-fullscreen\):not\(\.art-fullscreen-web\) \.art-control-subtitle,[\s\S]*?display: none !important;/,
    )?.[0];
    expect(hideBlock).toContain(".art-control-subtitle");
    expect(hideBlock).toContain(".art-controls-center");
    for (const keep of [
      ".art-control-playAndPause",
      ".art-control-next",
      ".art-control-volume",
      ".art-control-time",
      ".art-control-setting",
      ".art-control-pip",
      ".art-control-fullscreen",
    ]) {
      expect(hideBlock).not.toContain(keep);
    }
    expect(player).not.toMatch(
      /\.art-control-next,[\s\S]{0,300}display: none !important/,
    );
    expect(player).not.toMatch(
      /\.art-control-pip,[\s\S]{0,300}display: none !important/,
    );
  });

  it("底栏弹幕开关与设置归组到右侧观看控件区，中栏右对齐且按钮尺寸/间距与右侧 .art-control 一致", () => {
    const centerBlock = player.match(
      /\/\* 弹幕双按钮归组到右侧观看控件区[\s\S]*?\.art-video-player \.art-controls-center \{[\s\S]*?\n\}/,
    )?.[0];
    expect(centerBlock).toBeTruthy();
    expect(centerBlock).toContain("justify-content: flex-end !important;");
    expect(centerBlock).toContain("padding-right: 0 !important;");
    expect(centerBlock).toContain("padding-left: 0 !important;");
    expect(centerBlock).not.toContain("justify-content: center");

    const pluginBlock = player.match(
      /\.art-video-player \.art-controls-center \.artplayer-plugin-danmuku \{[\s\S]*?\n\}/,
    )?.[0];
    expect(pluginBlock).toBeTruthy();
    expect(pluginBlock).toContain("gap: 0 !important;");
    expect(pluginBlock).toContain("height: 100% !important;");
    expect(pluginBlock).toContain("width: auto !important;");

    const buttonBlock = player.match(
      /\.art-video-player \.art-controls-center \.artplayer-plugin-danmuku \.apd-config,\s*\.art-video-player \.art-controls-center \.artplayer-plugin-danmuku \.apd-toggle \{[\s\S]*?\n\}/,
    )?.[0];
    expect(buttonBlock).toBeTruthy();
    expect(buttonBlock).toContain("width: var(--art-control-height);");
    expect(buttonBlock).toContain("min-width: var(--art-control-height);");
    expect(buttonBlock).toContain("height: 100% !important;");
    expect(buttonBlock).toContain("flex: 0 0 auto;");
  });

  it("按能力只渲染一个全屏按钮：支持元素全屏走原生全屏，否则回退网页全屏", () => {
    expect(player).toContain("fullscreen: canElementFullscreen");
    expect(player).toContain("fullscreenWeb: !canElementFullscreen");
    expect(player).not.toMatch(/fullscreen:\s*true,\s*\n\s*fullscreenWeb:\s*true/);
  });

  it("弹幕默认半屏 + 80% 不透明度 + 8s 舒缓 + 自适应字号 + 防重叠/同步倍速", () => {
    expect(player).toContain('margin: [10, "50%"]');
    expect(player).toContain("opacity: 0.8");
    expect(player).toContain("speed: 8");
    expect(player).toContain("antiOverlap: props.danmaku.settings.antiOverlap");
    expect(player).toContain(
      "synchronousPlayback: props.danmaku.settings.synchronousPlayback",
    );
    expect(player).toContain("computeDefaultDanmakuFontSize");
    expect(player).toContain("reportEffectiveFontSize");
    expect(player).toContain("settings.fontSize");
  });

  it("原生插件设置气泡被统一设置面板替代，全屏内浮层挂在播放器根节点", () => {
    expect(player).toContain(".apd-config-panel");
    expect(player).toContain(".apd-style-panel");
    expect(player).toContain('closest?.(".apd-config")');
    expect(player).toContain("danmakuSettingsTarget.value = player");
    expect(player).toContain("class=\"lava-player-danmaku-settings\"");
    expect(player).toContain("z-index: 120");
  });

  it("弹幕设置入口迁到播放器下方弹幕行，手机底部抽屉 / 桌面居中弹框", () => {
    expect(control).toContain('aria-label="弹幕设置"');
    expect(control).toContain('icon="fluent:options-24-regular"');
    expect(control).toContain("settingsOpen = true");
    expect(control).toContain("<UniModal");
    expect(control).toContain("<NDrawer");
    expect(control).toContain("useCloseWatcher(");
    expect(control).toContain("AnimeDanmakuSettingsPanel");
    expect(control).toContain("displayedCount");
    expect(panel).toContain("DANMAKU_DENSITY_OPTIONS");
    expect(panel).toContain("当前显示");
    expect(panel).toContain("不透明度");
    expect(panel).toContain("显示区域");
    expect(panel).toContain("弹幕字号");
    expect(panel).toContain("滚动速度");
    expect(panel).toContain("显示类型");
    expect(panel).toContain("防重叠");
    expect(panel).toContain("同步倍速");
    expect(panel).toContain("恢复自适应");
    expect(panel).toContain("1/4");
    expect(panel).toContain("半屏");
    expect(panel).toContain("3/4");
    expect(panel).toContain("满屏");
  });

  it("防回归：隐藏控制栏零悬浮插件、锁屏隐藏控制项、ASS 字幕层级高于弹幕", () => {
    expect(player).toContain(
      ".art-video-player:not(.art-control-show):not(.art-hover) .art-controls-center .artplayer-plugin-danmuku",
    );
    expect(player).toContain(".art-video-player.art-lock > .art-bottom");
    expect(player).toMatch(/z-index:\s*35;/);
    // Artplayer 内置 .art-danmuku 层为 z-index: 30，ASS 画布固定使用 35 压在弹幕之上
    expect(player).toContain(".art-danmuku(30)");
    expect(player).toContain("left: 62px;");
    expect(control).not.toContain("bgmid");
    expect(player).not.toContain("bgmid");
  });

  it("弹幕排版对标 B 站：字号自适应 + 1.5× 行高 + 黑体 600 + 四向细黑边", () => {
    const block = player.match(
      /\.art-video-player \.art-danmuku > div \{[\s\S]*?\n\}/,
    )?.[0];
    expect(block).toBeTruthy();
    expect(block).toContain(
      'font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "SimHei", sans-serif !important;',
    );
    expect(block).toContain(
      "font-size: var(--lava-danmaku-font-size, 16px) !important;",
    );
    expect(block).toContain("font-weight: 600 !important;");
    expect(block).toContain(
      "line-height: var(--lava-danmaku-line-height, 1.5) !important;",
    );
    expect(block).toContain(
      "text-shadow: 1px 0 1px rgba(0, 0, 0, 0.8), 0 1px 1px rgba(0, 0, 0, 0.8), 0 -1px 1px rgba(0, 0, 0, 0.8), -1px 0 1px rgba(0, 0, 0, 0.8) !important;",
    );
    expect(block).not.toContain("Microsoft JhengHei");
    // 字号/行高由 CSS 变量下发，覆盖插件每条弹幕节点的内联样式
    expect(player).toContain(
      'root.style.setProperty("--lava-danmaku-font-size", `${targetFontSize}px`)',
    );
    expect(player).toContain(
      'root.style.setProperty("--lava-danmaku-line-height", String(lineHeight))',
    );
    expect(player).toContain("computeAutoDanmakuFontSize(height)");
    expect(player).toContain("danmakuLineHeightForSpacing(lineSpacing)");
    expect(player).toContain("props.danmaku.settings.lineSpacing");
    expect(player).toContain("reapplyDensity()");

    const typography = readSource("utils/danmaku-typography.ts");
    expect(typography).toContain("export const DANMAKU_FONT_SIZE_MIN = 10;");
    expect(typography).toContain("export const DANMAKU_FONT_SIZE_MAX = 32;");
    expect(typography).toContain("8 + height * 0.02");
    expect(typography).toContain("DANMAKU_LINE_SPACING_VALUES");
    expect(typography).toMatch(/compact:[\s\S]*?ratio: 1\.3,/);
    expect(typography).toMatch(/standard:[\s\S]*?ratio: 1\.5,/);
    expect(typography).toMatch(/loose:[\s\S]*?ratio: 1\.75,/);
    expect(typography).toContain("对标 B 站");
    expect(typography).toContain("danmakuLineHeightForSpacing");

    const preferences = readSource("utils/danmaku-preferences.ts");
    expect(preferences).toContain("lineSpacing: DanmakuLineSpacing");
    expect(preferences).toContain("lineSpacing: DANMAKU_DEFAULT_LINE_SPACING");
    expect(preferences).toContain("isDanmakuLineSpacing(");
    expect(preferences).toContain("DANMAKU_FONT_SIZE_MAX");
    expect(preferences).toContain("DANMAKU_FONT_SIZE_MIN");
  });

  it("行间距设置面板三档可选且持久化到 localStorage", () => {
    expect(panel).toContain("行间距");
    expect(panel).toContain('aria-label="弹幕行间距"');
    expect(panel).toContain("lineSpacingOptions");
    expect(panel).toContain("lineSpacingMeta");
    expect(panel).toContain("danmaku.settings.lineSpacing = item.value");
    expect(panel).toContain('role="group"');
    expect(panel).toContain("{{ lineSpacingMeta.ratio }}× 行高");
    expect(panel).not.toContain("12–32px");
    const composable = readSource("composables/danmaku.ts");
    expect(composable).toContain("useLocalStorage<Record<string, unknown>>");
    expect(composable).toContain("DANMAKU_PREFERENCES_KEY");
    expect(composable).toContain("normalizeDanmakuPreferences");
    expect(composable).toContain("storedPreferences.value = { ...value };");
    expect(composable).toContain("{ deep: true }");
  });

  it("后台 /admin/danmaku 提供 3 个渠道预设与 13 个中文多选标签", () => {
    const admin = readSource("pages/admin/danmaku.vue");
    expect(admin).toContain("DANMAKU_CHANNEL_OPTIONS");
    expect(admin).toContain("DEFAULT_DANMAKU_ALLOWED_SOURCES");
    expect(admin).toContain("二次元核心 + 正版兜底（推荐）");
    expect(admin).toContain("仅二次元核心");
    expect(admin).toContain("全部渠道");
    expect(admin).toContain("SOURCE_ORDER");
    expect(admin).toContain("LIKE_SWITCH=false");
    expect(admin).toContain("弹幕渠道过滤（仅自建 danmu_api 生效）");
    expect(admin).toContain("allowedSources");
  });

  it("播放页弹幕行、选源与设置弹窗/抽屉以及后台弹幕源页均提供克制无边框 Beta 提示", () => {
    const admin = readSource("pages/admin/danmaku.vue");
    const betaTagClass =
      "inline-flex h-4 shrink-0 items-center rounded-xs bg-blue-50 px-1.5 text-[10px] font-medium leading-none text-blue-600 dark:bg-blue-950/40 dark:text-blue-400";
    expect(control).toContain(betaTagClass);
    expect(control.match(/>\s*Beta\s*</g)?.length).toBeGreaterThanOrEqual(5);
    expect(control).toContain("弹幕功能目前处于 Beta 测试阶段");
    expect(control).toContain("自动匹配不准时可手动切换渠道或剧集");
    expect(control).toContain("仅换弹幕，不影响视频播放");
    expect(control).toContain("readySummary");
    expect(control).toContain("readySummary.countText");
    expect(control).toContain("readySummary.episode");
    expect(admin).toContain("Beta");
    expect(admin).toContain("弹幕功能目前处于 Beta 测试阶段");
    expect(admin).toContain(betaTagClass);
    expect(admin).not.toContain("rounded-[");
  });
});
