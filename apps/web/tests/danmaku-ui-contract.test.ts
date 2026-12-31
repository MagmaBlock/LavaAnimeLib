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
});
