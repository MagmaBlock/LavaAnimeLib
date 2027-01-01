<template>
  <div
    class="relative w-full aspect-w-16 aspect-h-9 bg-black overflow-hidden select-none"
    :class="{ 'lava-danmaku-unavailable': props.danmakuAvailable === false }"
  >
    <div
      id="artContainer"
      class="absolute top-0 w-full h-full select-none"
    ></div>
  </div>

  <Teleport v-if="subtitlePanelTarget" :to="subtitlePanelTarget">
    <div
      v-show="subtitlePanelOpen"
      class="lava-subtitle-panel"
      @click.stop
    >
      <AnimeSubtitlePanel
        :subtitle="props.subtitle"
        compact
        show-close
        @select-track="(id: string) => emit('select-subtitle', id)"
        @update:enabled="(value: boolean) => emit('update:subtitle-enabled', value)"
        @upload-local="(file: File) => emit('upload-local-subtitle', file)"
        @clear-local="emit('clear-local-subtitle')"
        @retry="emit('retry-subtitle')"
        @update:offset="(value: number) => emit('update:subtitle-offset', value)"
        @reset-preference="emit('reset-subtitle-preference')"
        @close="subtitlePanelOpen = false"
      />
    </div>
  </Teleport>

  <!-- 播放器内统一弹幕设置浮层：挂到 .art-video-player 根节点内，原生全屏时同样可见可调 -->
  <Teleport v-if="danmakuSettingsTarget" :to="danmakuSettingsTarget">
    <div
      v-show="playerSettingsOpen"
      class="lava-player-danmaku-settings"
      @click.self="playerSettingsOpen = false"
    >
      <div
        class="lava-player-danmaku-settings-card"
        role="dialog"
        aria-label="弹幕设置"
        @click.stop
      >
        <header class="lava-player-danmaku-settings-head">
          <div class="min-w-0 flex-1">
            <h2 class="text-base font-semibold text-gray-800 dark:text-zinc-100">
              弹幕设置
            </h2>
            <p class="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
              调整密度、透明度与显示效果，自动保存并实时生效
            </p>
          </div>
          <button
            type="button"
            class="grid h-8 w-8 shrink-0 place-items-center rounded-pill text-gray-500 transition hover:bg-black/5 active:scale-90 dark:text-gray-400 dark:hover:bg-white/10"
            aria-label="关闭弹幕设置"
            @click="playerSettingsOpen = false"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                d="M18.3 5.71a1 1 0 0 0-1.41 0L12 10.59 7.11 5.7A1 1 0 0 0 5.7 7.11L10.59 12 5.7 16.89a1 1 0 1 0 1.41 1.41L12 13.41l4.89 4.89a1 1 0 0 0 1.41-1.41L13.41 12l4.89-4.89a1 1 0 0 0 0-1.4z"
              />
            </svg>
          </button>
        </header>
        <div class="lava-player-danmaku-settings-body">
          <AnimeDanmakuSettingsPanel :danmaku="props.danmaku" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import Artplayer from "artplayer";
import artplayerPluginDanmuku from "artplayer-plugin-danmuku";
import SubtitlesOctopus from "libass-wasm/dist/js/subtitles-octopus.js";
import type { SubtitlesOctopusInstance } from "libass-wasm/dist/js/subtitles-octopus.js";
import { useLocalStorage, useThrottleFn, watchDebounced } from "@vueuse/core";
import type { FileData, ParseResult } from "~/composables/anime";
import type { MediaCapabilityResult } from "~/composables/media-capability";
import { buildPlayerFatalReason } from "~/composables/probe-playback";
import type {
  SubtitleControllerState,
  SubtitleTrack,
} from "~/composables/subtitle-types";
import { convertSubtitleToAss } from "~/composables/subtitle-format";
import { decodeSubtitleBuffer } from "~/composables/subtitle-encoding";
import type { DanmakuStore } from "~/composables/danmaku";
import {
  DANMAKU_FONT_SIZE_MAX,
  DANMAKU_FONT_SIZE_MIN,
  computeAutoDanmakuFontSize,
  danmakuLineHeightForSpacing,
  type DanmakuLineSpacing,
} from "~/utils/danmaku-typography";

const props = defineProps<{
  activeFile?: (FileData[number] & { parseResult: ParseResult }) | null;
  subtitle: SubtitleControllerState;
  fileList?: FileData;
  capability?: MediaCapabilityResult | null;
  /** 是否展示播放器内的弹幕插件控制条（仅已绑定 Bangumi 且弹幕源可用时） */
  danmakuAvailable?: boolean;
  /** 弹幕状态与偏好设置（密度、透明度、区域、字号等） */
  danmaku: DanmakuStore;

  findNextEpisode: (ep?: string) => string | undefined;
  changeEpisode: (ep: string) => Promise<string | undefined>;
  reportView: (isWebPlayer: boolean, watchMethod: string) => Promise<void>;
  resolveFileUrl: (index: number, force?: boolean) => Promise<string>;
}>();

const emit = defineEmits<{
  "player-created": [instance: any];
  "select-subtitle": [id: string];
  "update:subtitle-enabled": [value: boolean];
  "update:subtitle-offset": [value: number];
  "upload-local-subtitle": [file: File];
  "clear-local-subtitle": [];
  "retry-subtitle": [];
  "reset-subtitle-preference": [];
  "subtitle-status": [payload: { status: "idle" | "loading" | "ready" | "error"; error: string | null }];
}>();

const message = useMessage();
const notification = useNotification();
const route = useRoute();

const rememberRate = useLocalStorage("rememberRate", false);
const webFullscreenHintShown = useLocalStorage(
  "subtitleWebFullscreenHint",
  false,
);

const MAX_SUBTITLE_BYTES = 10 * 1024 * 1024;

const subtitlePanelOpen = ref(false);
const subtitlePanelTarget = shallowRef<HTMLElement | null>(null);
const playerSettingsOpen = ref(false);
const danmakuSettingsTarget = shallowRef<HTMLElement | null>(null);

let artInstance: Artplayer | null = null;
let subtitleInstance: SubtitlesOctopusInstance | null = null;
let loadToken = 0;
let lastLoadedTrackId: string | null = null;
let subtitleWorkerBroken = false;
let playerReady = false;
let resizeBound = false;
let resizeTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let windowResizeHandler: (() => void) | null = null;
let orientationHandler: (() => void) | null = null;
let pipHandler: (() => void) | null = null;
let nativeFullscreenHandler: (() => void) | null = null;
let airplayHandler: (() => void) | null = null;

interface DanmakuPluginLike {
  option?: { fontSize?: number | string | null };
  config?: (option: Record<string, unknown>) => unknown;
}
let danmakuFontTimer: ReturnType<typeof setTimeout> | null = null;
let danmakuFontBound = false;
let appliedDanmakuFontSize: number | null = null;
let appliedDanmakuLineSpacing: DanmakuLineSpacing | null = null;
let danmakuConfigClickHandler: ((event: Event) => void) | null = null;

const canElementFullscreen =
  typeof document !== "undefined" &&
  !!(
    document.fullscreenEnabled ||
    (document as any).webkitFullscreenEnabled ||
    (document as any).mozFullScreenEnabled ||
    (document as any).msFullscreenEnabled
  );

const activeTrack = computed<SubtitleTrack | null>(
  () =>
    props.subtitle.tracks.find(
      (track) => track.id === props.subtitle.activeTrackId,
    ) ?? null,
);

function emitStatus(
  status: "idle" | "loading" | "ready" | "error",
  error: string | null = null,
) {
  emit("subtitle-status", { status, error });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

async function fetchSubtitleContent(track: SubtitleTrack): Promise<string> {
  if (track.source === "local") {
    if (!track.content) throw new Error("本地字幕内容为空");
    return convertSubtitleToAss(track.content, track.format);
  }

  if (track.fileIndex == null) throw new Error("字幕文件索引缺失");

  let url = await props.resolveFileUrl(track.fileIndex, false);

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`字幕请求失败（HTTP ${response.status}）`);
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("text/html")) {
        throw new Error("字幕地址返回了网页，可能已过期");
      }
      const contentLength = Number(response.headers.get("content-length") ?? 0);
      if (contentLength > MAX_SUBTITLE_BYTES) {
        throw new Error("字幕文件过大（超过 10MB）");
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_SUBTITLE_BYTES) {
        throw new Error("字幕文件过大（超过 10MB）");
      }
      const decoded = decodeSubtitleBuffer(buffer);
      return convertSubtitleToAss(decoded.text, track.format);
    } catch (error) {
      if (attempt === 0) {
        // 签名 URL 可能已过期；强制刷新一次再试。
        url = await props.resolveFileUrl(track.fileIndex, true);
        continue;
      }
      if ((error as Error)?.name === "AbortError") {
        throw new Error("字幕请求超时，请重试");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error("字幕加载失败");
}

let libassAssetsPreloaded = false;

function preloadSubtitleRuntime() {
  if (libassAssetsPreloaded) return;
  libassAssetsPreloaded = true;
  // 首次冷启动时字体 5.1MB、wasm 2.2MB 是渲染器初始化的主要耗时，
  // 提前与字幕文本/视频首帧并行下载；PWA CacheFirst 会缓存后续命中。
  void fetch("/libass-wasm/default.woff2", { cache: "force-cache" }).catch(
    () => undefined,
  );
  void fetch("/libass-wasm/subtitles-octopus-worker.wasm", {
    cache: "force-cache",
  }).catch(() => undefined);
}

function ensureSubtitleInstance(initialContent: string): SubtitlesOctopusInstance {
  if (subtitleInstance) return subtitleInstance;
  if (!artInstance) throw new Error("播放器尚未就绪");

  const instance = new SubtitlesOctopus({
    video: artInstance.video,
    subContent: initialContent,
    workerUrl: "/libass-wasm/subtitles-octopus-worker.js",
    fallbackFont: "/libass-wasm/default.woff2",
    debug: import.meta.dev,
    targetFps: 30,
    renderMode: "wasm-blend",
    // 4K + DPR2 时避免生成 7680×4320 的巨型画布；2160 足够保留 4K 字幕清晰度。
    maxRenderHeight: 2160,
    onError: (error) => {
      subtitleWorkerBroken = true;
      emitStatus("error", errorMessage(error));
      lastLoadedTrackId = null;
    },
  });

  // 网页全屏会把 .art-video-player 移到 body，不能再依赖 #artContainer 的 CSS 作用域。
  // 层级高于 .art-danmuku(30)，确保 ASS 字幕永远压在弹幕之上。
  instance.canvas.style.zIndex = "35";
  instance.canvas.style.pointerEvents = "none";

  subtitleInstance = instance;
  bindSubtitleResize();
  return instance;
}

function disposeSubtitleInstance() {
  subtitleWorkerBroken = false;
  if (subtitleInstance) {
    try {
      subtitleInstance.dispose();
    } catch {
      // 播放器销毁过程中 worker 可能已经终止
    }
    subtitleInstance = null;
  }
  lastLoadedTrackId = null;
}

function refreshSubtitleGeometry() {
  if (!subtitleInstance || !artInstance?.video) return;
  subtitleInstance.pixelRatio = window.devicePixelRatio || 1;
  subtitleInstance.resize();
  subtitleInstance.setCurrentTime(
    artInstance.video.currentTime + props.subtitle.offset,
  );
}

function scheduleSubtitleRefresh(delay = 100) {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeTimer = null;
    refreshSubtitleGeometry();
  }, delay);
}

function bindSubtitleResize() {
  if (resizeBound || !artInstance) return;
  resizeBound = true;

  artInstance.on("fullscreen", () => {
    closeSubtitlePanelOutsideFullscreen();
    scheduleSubtitleRefresh(100);
  });
  artInstance.on("fullscreenWeb", () => {
    closeSubtitlePanelOutsideFullscreen();
    scheduleSubtitleRefresh(100);
  });
  artInstance.on("resize", () => scheduleSubtitleRefresh(100));
  artInstance.on("aspectRatio", () => scheduleSubtitleRefresh(100));
  artInstance.on("video:loadedmetadata", () => scheduleSubtitleRefresh(50));

  windowResizeHandler = () => scheduleSubtitleRefresh(100);
  orientationHandler = () => scheduleSubtitleRefresh(300);
  window.addEventListener("resize", windowResizeHandler);
  window.addEventListener("orientationchange", orientationHandler);
}

async function applySubtitle() {
  if (!playerReady || !artInstance) return;

  const token = ++loadToken;
  const track = activeTrack.value;

  if (!props.subtitle.enabled || !track) {
    if (subtitleInstance) {
      try {
        subtitleInstance.freeTrack();
      } catch {
        // ignore
      }
    }
    lastLoadedTrackId = null;
    emitStatus("idle", null);
    return;
  }

  preloadSubtitleRuntime();

  if (track.id === lastLoadedTrackId && subtitleInstance) {
    subtitleInstance.timeOffset = props.subtitle.offset;
    subtitleInstance.setCurrentTime(
      artInstance.video.currentTime + props.subtitle.offset,
    );
    emitStatus("ready", null);
    return;
  }

  if (subtitleWorkerBroken) {
    disposeSubtitleInstance();
  }

  emitStatus("loading", null);

  try {
    const assContent = await fetchSubtitleContent(track);
    if (token !== loadToken || !playerReady || !artInstance) return;

    if (!subtitleInstance) {
      ensureSubtitleInstance(assContent);
    } else {
      subtitleInstance.setTrack(assContent);
    }

    if (!subtitleInstance) throw new Error("字幕渲染器初始化失败");
    if (subtitleWorkerBroken) throw new Error("字幕渲染器启动失败");
    subtitleInstance.timeOffset = props.subtitle.offset;
    subtitleInstance.setCurrentTime(
      artInstance.video.currentTime + props.subtitle.offset,
    );
    lastLoadedTrackId = track.id;
    emitStatus("ready", null);
    scheduleSubtitleRefresh(50);
  } catch (error) {
    if (token !== loadToken) return;
    lastLoadedTrackId = null;
    if (subtitleInstance) {
      try {
        subtitleInstance.freeTrack();
      } catch {
        // ignore
      }
    }
    emitStatus("error", errorMessage(error));
  }
}

function clearSubtitleOnNonVideo() {
  if (subtitleInstance) {
    try {
      subtitleInstance.freeTrack();
    } catch {
      // ignore
    }
  }
  lastLoadedTrackId = null;
  emitStatus("idle", null);
}

interface ArtplayerInternals {
  template?: { $player?: HTMLElement };
}

function setupSubtitlePanel() {
  if (!artInstance) return;
  // 面板必须挂在 .art-video-player 根节点下：.art-layers 自带 z-index:40 的
  // 层叠上下文，放在里面的面板永远盖不过 .art-mask(50) / .art-bottom(60)。
  // Artplayer 未公开 template，这里是唯一稳定的根节点访问方式。
  const player = (artInstance as unknown as ArtplayerInternals).template?.$player;
  if (player) {
    subtitlePanelTarget.value = player;
    danmakuSettingsTarget.value = player;
  }
}

function closeSubtitlePanelOutsideFullscreen() {
  if (!artInstance) return;
  if (!artInstance.fullscreen && !artInstance.fullscreenWeb) {
    subtitlePanelOpen.value = false;
  }
}

function setupPlatformNotices() {
  if (!artInstance?.video) return;
  const video = artInstance.video;

  pipHandler = () => {
    if (activeTrack.value) {
      message.info("画中画不支持外挂字幕，退出画中画后字幕会恢复", {
        duration: 4000,
      });
    }
  };
  nativeFullscreenHandler = () => {
    if (activeTrack.value && !canElementFullscreen) {
      message.info("原生全屏无法显示外挂字幕，建议使用网页全屏", {
        duration: 4000,
      });
    }
  };
  airplayHandler = () => {
    if ((video as any).webkitCurrentPlaybackTargetIsWireless && activeTrack.value) {
      message.info("AirPlay 播放时外挂字幕不会显示", { duration: 4000 });
    }
  };

  video.addEventListener("enterpictureinpicture", pipHandler);
  (video as any).addEventListener("webkitbeginfullscreen", nativeFullscreenHandler);
  (video as any).addEventListener(
    "webkitcurrentplaybacktargetiswirelesschanged",
    airplayHandler,
  );
}

function getPlayerRootEl(): HTMLElement | null {
  return (
    ((artInstance as unknown as { template?: { $player?: HTMLElement } })
      ?.template?.$player as HTMLElement | undefined) ?? null
  );
}

function getDanmakuPlugin(): DanmakuPluginLike | null {
  // Artplayer 会把插件返回对象直接挂到实例自身（art.artplayerPluginDanmuku），
  // 兼容部分版本挂在 art.plugins 下的情况。
  const instance = artInstance as unknown as {
    artplayerPluginDanmuku?: DanmakuPluginLike;
    plugins?: { artplayerPluginDanmuku?: DanmakuPluginLike };
  } | null;
  return instance?.artplayerPluginDanmuku ?? instance?.plugins?.artplayerPluginDanmuku ?? null;
}

/**
 * 弹幕字号：用户手动设置优先；否则对标 B 站随播放器渲染高度平滑自适应。
 * f(h) = clamp(round(8 + 0.02 × h), 11, 25)：
 * 211px 手机竖屏 → 12px；180px 极窄竖屏 → 12px；375px 手机横屏全屏 → 16px；
 * 460–540px 桌面窗口 → 17–19px；720–1080px 桌面全屏 → 22–25px。
 */
function computeDefaultDanmakuFontSize(): number {
  const root = getPlayerRootEl();
  if (!root) return 16;
  const height = root.clientHeight || artInstance?.height || 0;
  return computeAutoDanmakuFontSize(height);
}

function syncDanmakuPresentation() {
  const root = getPlayerRootEl();
  if (!root) return;
  const height = root.clientHeight || artInstance?.height || 0;
  if (height > 0) {
    root.style.setProperty("--lava-danmaku-player-height", `${height}px`);
    root.classList.toggle("lava-danmaku-short", height < 320);
  }
  const configuredFontSize = props.danmaku.settings.fontSize;
  const targetFontSize =
    typeof configuredFontSize === "number" &&
    Number.isFinite(configuredFontSize)
      ? Math.min(
          DANMAKU_FONT_SIZE_MAX,
          Math.max(DANMAKU_FONT_SIZE_MIN, Math.round(configuredFontSize)),
        )
      : computeDefaultDanmakuFontSize();
  props.danmaku.reportEffectiveFontSize(targetFontSize);
  // 字号与行高通过 CSS 变量下发给 .art-danmuku 弹幕节点（!important 覆盖插件内联样式）：
  // 行高直接放大节点 clientHeight，插件的防重叠排轨引擎（getDanmuTop）读取的正是该高度，
  // 从而自动把上下轨道拉开到 1.5× 字号间距（12px→18px、18px→27px、24px→36px）。
  const lineSpacing = props.danmaku.settings.lineSpacing;
  const lineHeight = danmakuLineHeightForSpacing(lineSpacing);
  root.style.setProperty("--lava-danmaku-font-size", `${targetFontSize}px`);
  root.style.setProperty("--lava-danmaku-line-height", String(lineHeight));

  const plugin = getDanmakuPlugin();
  if (!plugin?.config) return;
  const current = plugin.option?.fontSize;
  const fontChanged =
    appliedDanmakuFontSize !== targetFontSize ||
    (typeof current === "number" &&
      Math.abs(current - targetFontSize) > 0.01);
  const spacingChanged = appliedDanmakuLineSpacing !== lineSpacing;
  if (!fontChanged && !spacingChanged) return;
  appliedDanmakuFontSize = targetFontSize;
  appliedDanmakuLineSpacing = lineSpacing;
  try {
    if (fontChanged) plugin.config({ fontSize: targetFontSize });
    // 字号/行间距变化后插件只重置等待队列；用当前原始弹幕与密度重载，让新排版立即生效
    props.danmaku.reapplyDensity();
  } catch {
    // 播放器销毁/插件异常不阻塞播放
  }
}

function scheduleDanmakuPresentation(delay = 100) {
  if (danmakuFontTimer) clearTimeout(danmakuFontTimer);
  danmakuFontTimer = setTimeout(() => {
    danmakuFontTimer = null;
    syncDanmakuPresentation();
  }, delay);
}

function bindDanmakuPresentation() {
  if (!artInstance || danmakuFontBound) return;
  danmakuFontBound = true;
  const root = getPlayerRootEl();
  if (root) {
    // 原生插件设置气泡在手机矮框/全屏内会被裁切或难以操作；
    // 改为拦截 .apd-config 点击，打开播放器根节点内的统一设置浮层。
    danmakuConfigClickHandler = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.(".apd-config")) return;
      if (target.closest(".apd-config-panel")) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      playerSettingsOpen.value = true;
    };
    root.addEventListener("click", danmakuConfigClickHandler, true);
  }
  artInstance.on("resize", () => scheduleDanmakuPresentation(80));
  artInstance.on("fullscreen", () => scheduleDanmakuPresentation(160));
  artInstance.on("fullscreenWeb", () => scheduleDanmakuPresentation(160));
  artInstance.on("aspectRatio", () => scheduleDanmakuPresentation(80));
  syncDanmakuPresentation();
  scheduleDanmakuPresentation(120);
}

watch(
  () =>
    [props.danmaku.settings.fontSize, props.danmaku.settings.lineSpacing] as const,
  () => scheduleDanmakuPresentation(0),
  { flush: "post" },
);

onMounted(() => {
  // 关闭 Artplayer 内置的盲目重连，改由 video:error 按错误码处理
  Artplayer.RECONNECT_TIME_MAX = 0;
  // iPhone / 不支持元素全屏的浏览器：禁用双击原生全屏，避免字幕消失。
  Artplayer.DBCLICK_FULLSCREEN = canElementFullscreen;

  const options = {
    autoMini: true,
    autoplay: true,
    theme: "#2563eb",
    hotkey: true,
    volume: 1,
    pip: true,
    mutex: true,
    // 按能力只保留一个全屏按钮：支持元素全屏走原生全屏，否则回退网页全屏，
    // 避免底栏同时出现两个重复的全屏图标。
    fullscreen: canElementFullscreen,
    fullscreenWeb: !canElementFullscreen,
    lock: true,
    autoOrientation: true,
    airplay: true,
    fastForward: true,
    container: "#artContainer",
    setting: true,
    flip: true,
    playbackRate: true,
    aspectRatio: true,
    plugins: [
      artplayerPluginDanmuku({
        danmuku: [],
        emitter: false,
        antiOverlap: props.danmaku.settings.antiOverlap,
        synchronousPlayback: props.danmaku.settings.synchronousPlayback,
        // 始终留在底栏控制条内，绝不因窄屏脱离控制栏漂浮到画面上挡屏
        width: 0,
        fontSize: 16,
        // 默认只占上半屏、80% 不透明度、8 秒舒缓划过，贴近主流二次元播放器
        margin: [10, "50%"],
        opacity: 0.8,
        // 插件 speed 语义为「划过屏幕的秒数」，数值越大越慢；默认 8 秒更贴近主流番剧 App
        speed: 8,
        modes: [0, 1, 2],
        // 字号滑块范围 10–32px，支持小屏用户继续调小；实际渲染字号由 --lava-danmaku-font-size 统一下发
        FONT_SIZE: {
          min: DANMAKU_FONT_SIZE_MIN,
          max: DANMAKU_FONT_SIZE_MAX,
        },
        SPEED: {
          min: 0,
          max: 4,
          steps: [
            { name: "极慢", value: 10 },
            { name: "舒缓", value: 8 },
            { name: "适中", value: 6 },
            { name: "较快", value: 4 },
            { name: "极快", value: 2 },
          ],
        },
      }),
    ],
    settings: [
      {
        html: "记住播放倍速",
        tooltip: rememberRate.value ? "记住" : "关闭",
        switch: rememberRate.value,
        onSwitch: function (item: any) {
          const nextState = !item.switch;
          rememberRate.value = nextState;
          item.tooltip = nextState ? "记住" : "关闭";
          return nextState;
        },
      },
    ],
    controls: [
      {
        name: "next",
        index: 20,
        position: "left",
        html: '<i class="art-icon" style="display: flex;width: 26px;height: 26px;margin-top: 1px"><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"><path d="M7.58 16.89l5.77-4.07c.56-.4.56-1.24 0-1.63L7.58 7.11C6.91 6.65 6 7.12 6 7.93v8.14c0 .81.91 1.28 1.58.82zM16 7v10c0 .55.45 1 1 1s1-.45 1-1V7c0-.55-.45-1-1-1s-1 .45-1 1z" fill="currentColor"></path></svg></i>',
        tooltip: "下一话",
        click: useThrottleFn(function () {
          const newEp = props.findNextEpisode();
          if (newEp) {
            props.changeEpisode(newEp).catch((err: any) => {
              console.error("切换集数失败:", err);
            });
          }
        }, 1000),
      },
      {
        name: "subtitle",
        index: 30,
        position: "right",
        html: '<i class="art-icon" style="display: flex;width: 26px;height: 26px;margin-top: 1px"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 14H4V6h16v12zM6 10h2v2H6v-2zm0 4h8v2H6v-2zm10-4h2v2h-2v-2z" fill="currentColor"/></svg></i>',
        tooltip: "字幕",
        click: function () {
          subtitlePanelOpen.value = !subtitlePanelOpen.value;
        },
      },
    ],
  };

  artInstance = markRaw(new Artplayer(options as any));
  emit("player-created", artInstance);

  setupSubtitlePanel();
  setupPlatformNotices();
  bindDanmakuPresentation();

  let networkRetries = 0;
  let fatalErrorUrl: string | null = null;
  let fatalNotice: { reason: string; precise: boolean } | null = null;

  const clearRetryTimer = () => {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  watchDebounced(
    () => props.activeFile,
    async (newFile) => {
      if (!newFile?.url || !artInstance) return;

      networkRetries = 0;
      fatalErrorUrl = null;
      fatalNotice = null;
      clearRetryTimer();

      try {
        await artInstance.switchUrl(newFile.url);
        scheduleSubtitleRefresh(100);
      } catch (error) {
        console.error("切换视频失败:", error);
      }

      if (newFile?.parseResult?.extensionName?.type == "music") {
        message.info(`正在播放音乐 ${newFile?.name}`);
      }
    },
    { immediate: true, debounce: 500 },
  );

  const handleVideoError = () => {
    if (!artInstance) return;
    const errorCode = artInstance.video?.error?.code;
    artInstance.mask.show = false;
    artInstance.notice.show = "";

    if (errorCode !== 2 && errorCode !== 3 && errorCode !== 4) return;

    const currentUrl = props.activeFile?.url ?? "";

    if (errorCode === 2) {
      if (networkRetries >= 3) {
        message.error("网络中断，无法加载当前节点，请切换播放节点或片源", {
          duration: 8000,
        });
        return;
      }
      const delay = [1500, 3000, 5000][networkRetries] ?? 5000;
      networkRetries += 1;
      message.info(`网络中断，正在重试（${networkRetries}/3）`);
      clearRetryTimer();
      retryTimer = setTimeout(() => {
        if (!artInstance || props.activeFile?.url !== currentUrl) return;
        try {
          artInstance.video.load();
          artInstance.play().catch(() => {});
        } catch (error) {
          console.error("重试加载视频失败:", error);
        }
      }, delay);
      return;
    }

    clearRetryTimer();
    networkRetries = 0;
    if (fatalErrorUrl === currentUrl) return;
    fatalErrorUrl = currentUrl;

    const fatal = buildPlayerFatalReason(props.capability);
    fatalNotice = fatal;
    message.error(`${fatal.reason} 请切换同一话的其他片源，或使用外部播放器。`, {
      duration: 10000,
    });
  };

  // 播放器先报错、探测结果后到时，用具体编码原因补一条更精确的提示
  watch(
    () => props.capability,
    (capability) => {
      if (!fatalErrorUrl || props.activeFile?.url !== fatalErrorUrl) return;
      if (fatalNotice?.precise) return;
      const fatal = buildPlayerFatalReason(capability);
      if (!fatal.precise || fatalNotice?.reason === fatal.reason) return;
      fatalNotice = fatal;
      notification.warning({
        title: "已识别到具体编码",
        content: `${fatal.reason} 请切换同一话的其他片源，或使用外部播放器。`,
        duration: 10000,
      });
    },
  );

  artInstance.on("video:error", handleVideoError);
  artInstance.on("video:canplaythrough", () => {
    networkRetries = 0;
  });

  const reportPlaying = () => {
    if (
      !artInstance?.duration ||
      props.activeFile?.parseResult?.extensionName?.type != "video"
    ) {
      return;
    }
    if (route.query?.noReport) {
      return;
    }

    props.reportView(true, "WebPlayer");
  };

  artInstance.on("video:timeupdate", useThrottleFn(reportPlaying, 8000));
  artInstance.on("seek", useThrottleFn(reportPlaying, 3000));
  artInstance.on("video:ended", reportPlaying);

  artInstance.on("ready", () => {
    setTimeout(async () => {
      if (!artInstance) return;
      const count = usePageLifeCycle().getClickCount();
      if (count > 0) {
        artInstance.play();
      } else {
        artInstance.muted = true;
        artInstance.play();

        notification.create({
          type: "info",
          title: "静音播放",
          description: "因浏览器限制，本次自动播放为静音，关闭此消息恢复。",
          onClose: () => {
            if (artInstance) artInstance.muted = false;
          },
          duration: 10000,
        });
      }
    }, 200);
  });

  artInstance.on("fullscreenWeb", (value: boolean) => {
    if (value && !canElementFullscreen && !webFullscreenHintShown.value) {
      webFullscreenHintShown.value = true;
      // 等全屏布局稳定后再显示，避免被播放器自身的 notice 覆盖。
      setTimeout(() => {
        if (artInstance) {
          artInstance.notice.show = "已使用网页全屏以显示 ASS 字幕";
        }
      }, 200);
    }
  });

  artInstance.on("video:ratechange", (e: any) => {
    const rate = e.target?.playbackRate;
    if (typeof rate == "number") {
      localStorage.setItem("playbackRate", String(rate));
    }
  });

  artInstance.on("video:canplaythrough", () => {
    const rate = localStorage.getItem("playbackRate");
    if (typeof rate == "string" && rememberRate.value) {
      artInstance!.video.playbackRate = JSON.parse(rate);
    }
  });

  watch(
    () => props.activeFile,
    () => {
      artInstance?.controls.update({
        ...options.controls[0],
        disable: !props.findNextEpisode(),
      });
    },
    { immediate: true },
  );

  artInstance.on(
    "video:timeupdate",
    useThrottleFn(() => {
      if (!artInstance) return;
      if (artInstance.duration < 20 || !props.findNextEpisode()) return;
      const endingTime = artInstance.duration - artInstance.currentTime;
      if (endingTime <= 10) {
        artInstance.notice.show = `将在 ${Math.round(
          endingTime,
        )} 秒后播放下一话`;
      }
    }, 1000),
  );

  artInstance.on("video:ended", () => {
    const nextEp = props.findNextEpisode();
    if (nextEp) props.changeEpisode(nextEp);
  });

  playerReady = true;
  bindSubtitleResize();
  void applySubtitle();

  watch(
    [
      () => props.subtitle.activeTrackId,
      () => props.subtitle.enabled,
      () => props.subtitle.offset,
    ],
    () => {
      void applySubtitle();
    },
    { flush: "post" },
  );

  watch(
    () => props.subtitle.retryToken,
    () => {
      lastLoadedTrackId = null;
      void applySubtitle();
    },
  );

  watch(
    () => props.activeFile?.parseResult?.extensionName?.type,
    (type) => {
      if (type !== "video") {
        clearSubtitleOnNonVideo();
        subtitlePanelOpen.value = false;
      }
    },
  );
});

onBeforeUnmount(() => {
  loadToken += 1;
  playerReady = false;
  if (retryTimer) clearTimeout(retryTimer);
  if (resizeTimer) clearTimeout(resizeTimer);
  if (danmakuFontTimer) {
    clearTimeout(danmakuFontTimer);
    danmakuFontTimer = null;
  }
  const playerRoot = getPlayerRootEl();
  if (playerRoot && danmakuConfigClickHandler) {
    playerRoot.removeEventListener("click", danmakuConfigClickHandler, true);
  }
  danmakuConfigClickHandler = null;
  playerSettingsOpen.value = false;
  disposeSubtitleInstance();

  if (windowResizeHandler) {
    window.removeEventListener("resize", windowResizeHandler);
    windowResizeHandler = null;
  }
  if (orientationHandler) {
    window.removeEventListener("orientationchange", orientationHandler);
    orientationHandler = null;
  }
  if (artInstance?.video) {
    if (pipHandler) {
      artInstance.video.removeEventListener("enterpictureinpicture", pipHandler);
      pipHandler = null;
    }
    if (nativeFullscreenHandler) {
      (artInstance.video as any).removeEventListener(
        "webkitbeginfullscreen",
        nativeFullscreenHandler,
      );
      nativeFullscreenHandler = null;
    }
    if (airplayHandler) {
      (artInstance.video as any).removeEventListener(
        "webkitcurrentplaybacktargetiswirelesschanged",
        airplayHandler,
      );
      airplayHandler = null;
    }
  }

  subtitlePanelTarget.value = null;
  danmakuSettingsTarget.value = null;
  artInstance?.destroy();
  artInstance = null;
});
</script>

<style>
/* 播放器控制器调整更浅的背景，同时增大底边距（仅未锁定态，避免压过 Artplayer 原生 .art-lock 规则） */
.art-video-player:not(.art-lock) > .art-bottom {
  padding-bottom: 10px !important;
  background-image: linear-gradient(#0000, #0006, #0008) !important;
}

/*
 * 锁定态（.art-lock）：整条底栏彻底隐藏，不显示控制栏、进度条、迷你进度条或渐变阴影，
 * 也不能拦截点击。Artplayer 原生依靠 .art-lock .art-bottom 的 padding:0、
 * background-image:none 与子元素 translateY + overflow:hidden 把底栏移出画面；
 * 自定义的 !important padding-bottom / 渐变会把它顶回底边造成残留，因此这里整块隐藏。
 */
.art-video-player.art-lock > .art-bottom {
  display: none !important;
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
  padding: 0 !important;
  background-image: none !important;
}

.art-video-player.art-lock > .art-bottom * {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* 为移动端播放器增加左右间距  */
.art-mobile > .art-bottom > .art-controls {
  padding-right: 10px !important;
  padding-left: 10px !important;
}

/*
 * 手机端非全屏：Artplayer 顶部提示挪到左上角 40px 返回圆钮右侧同一行，
 * 垂直居中对齐、单行省略，避免与返回钮碰撞，也不挡画面中心与底部字幕。
 * 全屏（原生 / 网页全屏）与桌面端（lg+ 隐藏返回钮）保持 Artplayer 原位。
 */
@media (max-width: 1023.98px) {
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-notice {
    top: calc(12px + env(safe-area-inset-top, 0px));
    left: 62px;
    right: auto;
    width: auto;
    max-width: calc(100% - 76px);
    height: 40px;
    padding: 0;
    align-items: center;
  }

  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web)
    .art-notice
    .art-notice-inner {
    display: block;
    max-width: 100%;
    padding: 6px 10px;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

/*
 * 播放器内字幕按钮只在全屏/网页全屏出现：非全屏时页面已有字幕栏，
 * 窄屏（360px）工具栏必须把宽度留给播放、下一话、时间与全屏按钮。
 */
.art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-control-subtitle {
  display: none !important;
}

@media (max-width: 480px) {
  /* 手机竖屏非全屏：底栏 7 项 [播放/暂停] [下一集] [音量/静音] [时间] [设置] [小窗口] [单个全屏]，
     只收掉字幕按钮、重复全屏与底栏弹幕插件；左右 12px 内边距让进度条与按钮外缘对齐，
     图标视觉边缘自然贴近上方 16px 返回圆钮与下方 16px 卡片边缘。 */
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) > .art-bottom {
    padding-right: 12px !important;
    padding-left: 12px !important;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) > .art-bottom > .art-controls {
    padding-right: 0 !important;
    padding-left: 0 !important;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web).art-mobile
    > .art-bottom
    > .art-controls
    > .art-controls-left {
    margin-left: 0 !important;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web).art-mobile
    > .art-bottom
    > .art-controls
    > .art-controls-right {
    margin-right: 0 !important;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-controls .art-control {
    min-width: 36px;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-controls .art-control-time {
    padding: 0 3px !important;
    font-size: 11px !important;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-control-subtitle,
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-controls-center {
    display: none !important;
  }
}

@media (max-width: 360px) {
  /* ≤360px 极窄屏（如 320px）：图标与按钮宽微收到 32px，时间字号略收，
     保持 12px 左右内边距与 7 项零溢出。 */
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) {
    --art-control-icon-size: 30px;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-controls .art-control {
    min-width: 32px;
  }
  .art-video-player:not(.art-fullscreen):not(.art-fullscreen-web) .art-controls .art-control-time {
    padding: 0 2px !important;
    font-size: 10px !important;
  }
}

/*
 * 弹幕排版对标 B 站（字号自适应 × 1.5× 行高 × 清晰黑体 + 四向细黑边）：
 * 插件把 font-family: SimHei / font-weight: normal / line-height: 1.125 / 四向 1px 内联
 * 写在每条弹幕节点上，必须用 !important 覆盖；font-size 用 CSS 变量统一覆盖，
 * 这样手动字号 10–11px（低于插件内置 12px 下限）也能真实生效。
 * 插件防重叠排轨（getDanmuTop）按节点 clientHeight 计算轨道，line-height 拉开后
 * 轨道间距自动等于「字号 × 行高倍数」，无需修改插件源码，也不会上下行碰撞或半屏越界。
 */
.art-video-player .art-danmuku > div {
  font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "SimHei", sans-serif !important;
  font-size: var(--lava-danmaku-font-size, 16px) !important;
  font-weight: 600 !important;
  line-height: var(--lava-danmaku-line-height, 1.5) !important;
  text-shadow: 1px 0 1px rgba(0, 0, 0, 0.8), 0 1px 1px rgba(0, 0, 0, 0.8), 0 -1px 1px rgba(0, 0, 0, 0.8), -1px 0 1px rgba(0, 0, 0, 0.8) !important;
}

/*
 * 字幕画布样式。
 * 不能写成 #artContainer canvas：Artplayer 的网页全屏会把 .art-video-player
 * 移到 document.body，届时 #artContainer 不再是祖先，z-index 会失效。
 */
/*
 * 层级顺序：视频 < 弹幕层 .art-danmuku(30) < ASS 字幕 .libassjs-canvas(35)
 * < .art-layers(40) < .art-mask(50) < .art-bottom(60) < 字幕面板(80)。
 * ASS 字幕永远压在弹幕之上，且仍低于控制栏与字幕面板。
 */
.libassjs-canvas {
  z-index: 35;
  pointer-events: none;
}

/*
 * artplayer-plugin-danmuku 适配：
 * 1) 插件 width=0：无论窄屏还是全屏都留在 .art-controls-center 内，控制栏隐藏（无 .art-control-show/.art-hover）
 *    时随 .art-bottom 一起隐藏，绝不脱离底栏漂浮在画面上挡屏。
 * 2) 底栏遵循行业常规分区：左侧播放控制、中间干净留白、右侧观看与显示控制。插件默认把
 *    [弹幕开关][弹幕设置] 居中挂在 .art-controls-center，这里改为右对齐并清零右侧内边距与按钮间隙，
 *    两枚按钮与 Artplayer 右侧 .art-control 同为 --art-control-height 方形触控区（桌面 46px、
 *    移动/全屏随 --art-control-height 自适应），紧贴 [字幕/设置][画中画][全屏] 左侧形成连续控件组。
 * 3) 设置面板以 .art-controls 为定位基准（插件与 .apd-config 设为 static），水平居中、底边贴在控制栏上方，
 *    高度由播放器实际高度限制；矮播放器（.lava-danmaku-short）下内部改为紧凑双列网格，四个滑块全部完整可见可滑。
 * 4) 锁屏（.art-lock）由 .art-bottom 整块隐藏兜底；不可用态隐藏插件按钮。
 */
.art-video-player.art-lock > .art-bottom .artplayer-plugin-danmuku,
.art-video-player.art-lock > .artplayer-plugin-danmuku,
.lava-danmaku-unavailable .artplayer-plugin-danmuku {
  display: none !important;
  pointer-events: none !important;
}

.art-video-player:has(> .artplayer-plugin-danmuku) {
  margin-bottom: 0 !important;
}

/* 弹幕双按钮归组到右侧观看控件区：中栏只负责把插件推到最右端，不再居中漂浮 */
.art-video-player .art-controls-center {
  justify-content: flex-end !important;
  min-width: 0;
  padding-right: 0 !important;
  padding-left: 0 !important;
}

.art-video-player .art-controls-center .artplayer-plugin-danmuku {
  position: static !important;
  width: auto !important;
  height: 100% !important;
  padding: 0 !important;
  gap: 0 !important;
  background: transparent !important;
  border-radius: 0 !important;
  pointer-events: auto;
}

.art-video-player .art-controls-center .artplayer-plugin-danmuku .apd-config {
  position: static !important;
}

.art-video-player .art-controls-center .artplayer-plugin-danmuku .apd-config,
.art-video-player .art-controls-center .artplayer-plugin-danmuku .apd-toggle {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: var(--art-control-height);
  min-width: var(--art-control-height);
  height: 100% !important;
}

.art-video-player .artplayer-plugin-danmuku .apd-icon {
  width: 24px;
  height: 24px;
}

/* 控制栏隐藏时插件按钮与面板彻底不可见/不可点 */
.art-video-player:not(.art-control-show):not(.art-hover) .art-controls-center .artplayer-plugin-danmuku {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* 统一设置面板替代原生 hover 气泡：隐藏原生面板，避免在矮播放器/全屏中被裁切 */
.art-video-player .artplayer-plugin-danmuku .apd-config .apd-config-panel,
.art-video-player .artplayer-plugin-danmuku .apd-style .apd-style-panel {
  display: none !important;
}

.art-video-player.art-fullscreen .art-controls-center .artplayer-plugin-danmuku .apd-icon,
.art-video-player.art-fullscreen-web .art-controls-center .artplayer-plugin-danmuku .apd-icon {
  width: 28px;
  height: 28px;
}

/* 播放器内统一弹幕设置浮层：挂在 .art-video-player 根节点内，原生全屏同样可见可调 */
.lava-player-danmaku-settings {
  position: absolute;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: rgba(0, 0, 0, 0.58);
  pointer-events: auto;
}

.lava-player-danmaku-settings-card {
  display: flex;
  flex-direction: column;
  width: min(460px, 100%);
  max-height: calc(100% - 8px);
  overflow: hidden;
  border-radius: var(--radius-modal, 16px);
  background: #fff;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.4);
}

html.dark .lava-player-danmaku-settings-card {
  background: #18181c;
}

.lava-player-danmaku-settings-head {
  display: flex;
  flex-shrink: 0;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px 8px;
}

.lava-player-danmaku-settings-body {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px 16px 16px;
}

@media (max-height: 480px) {
  .lava-player-danmaku-settings {
    padding: 8px;
  }

  .lava-player-danmaku-settings-head {
    padding: 10px 14px 4px;
  }

  .lava-player-danmaku-settings-body {
    padding: 2px 14px 12px;
  }
}

.lava-subtitle-panel {
  position: absolute;
  right: 12px;
  bottom: 64px;
  display: flex;
  flex-direction: column;
  width: min(360px, calc(100% - 24px));
  max-height: calc(100vh - 84px);
  pointer-events: auto;
  z-index: 80;
}

/* 让 Panel 根节点继承这个确定的 max-height，内部 flex 列表才能正确收缩滚动。 */
.lava-subtitle-panel > * {
  max-height: inherit;
}

@media (max-height: 480px) {
  .lava-subtitle-panel {
    right: 8px;
    bottom: 52px;
    width: min(360px, calc(100% - 16px));
    max-height: calc(100vh - 64px);
  }
}
</style>
