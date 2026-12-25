<script setup lang="ts">
import { breakpointsTailwind, useBreakpoints } from "@vueuse/core";
import { resolvePlayerBackVisible } from "~/utils/mobile-nav";

/**
 * 番剧播放页手机端返回圆钮。
 * - 仅 < lg 渲染；位于视频容器左上角，不占用/遮挡 Artplayer 底部控制栏。
 * - 可见性严格跟随 Artplayer 控制栏显隐（非全屏播放自动隐藏），
 *   无播放器 / 无视频源 / 加载中 / 报错 / 需外部播放器时保底常显。
 */
const props = withDefaults(
  defineProps<{
    artInstance?: any | null;
    activeFileUrl?: string | null;
    noBrowser?: boolean;
    /** 页面级兜底（404 / 加载失败）时强制常显 */
    forceVisible?: boolean;
    /** 不使用视频容器定位，改为视口左上角固定定位 */
    floating?: boolean;
    fallback?: string;
  }>(),
  {
    artInstance: null,
    activeFileUrl: "",
    noBrowser: false,
    forceVisible: false,
    floating: false,
    fallback: "/",
  },
);

const breakpoints = useBreakpoints(breakpointsTailwind);
const isDesktop = breakpoints.greaterOrEqual("lg");
const { back } = useSafeBack();

const controlsShown = ref(true);
const playing = ref(false);
const fullscreen = ref(false);
const fullscreenWeb = ref(false);
const locked = ref(false);
const loading = ref(false);
const playerError = ref(false);

let currentArt: any = null;
const cleanups: Array<() => void> = [];

const liveArt = computed(() => {
  const art = props.artInstance;
  if (!art || art.isDestroy) return null;
  return art;
});

function resetState() {
  controlsShown.value = true;
  playing.value = false;
  fullscreen.value = false;
  fullscreenWeb.value = false;
  locked.value = false;
  loading.value = false;
  playerError.value = false;
}

function readState() {
  if (!currentArt) return;
  try {
    controlsShown.value =
      typeof currentArt.controls?.show === "boolean"
        ? currentArt.controls.show
        : controlsShown.value;
    playing.value = !!currentArt.playing;
    fullscreen.value = !!currentArt.fullscreen;
    fullscreenWeb.value = !!currentArt.fullscreenWeb;
    locked.value = !!currentArt.isLock;
    loading.value =
      typeof currentArt.loading?.show === "boolean"
        ? currentArt.loading.show
        : false;
    playerError.value = !!currentArt.video?.error;
  } catch {
    // 播放器正在销毁时忽略读取异常
  }
}

function unbind() {
  for (const fn of cleanups.splice(0)) fn();
  currentArt = null;
}

function bind(art: any) {
  unbind();
  resetState();
  if (!art || art.isDestroy) return;
  currentArt = art;
  const sync = () => readState();
  const events = [
    "control",
    "loading",
    "lock",
    "fullscreen",
    "fullscreenWeb",
    "video:play",
    "video:pause",
    "video:playing",
    "video:canplay",
    "video:canplaythrough",
    "video:waiting",
    "video:loadstart",
    "video:loadedmetadata",
    "video:error",
    "video:ended",
    "video:emptied",
  ];
  for (const name of events) {
    art.on(name, sync);
    cleanups.push(() => {
      try {
        art.off(name, sync);
      } catch {
        // ignore
      }
    });
  }
  sync();
}

watch(
  liveArt,
  (art) => {
    bind(art);
  },
  { immediate: true },
);

watch(
  () => props.activeFileUrl,
  () => {
    playerError.value = false;
    if (currentArt) readState();
  },
);

onBeforeUnmount(unbind);

const visible = computed(() => {
  if (props.forceVisible) return true;
  return resolvePlayerBackVisible({
    controlsShown: controlsShown.value,
    playing: playing.value,
    fullscreen: fullscreen.value,
    fullscreenWeb: fullscreenWeb.value,
    locked: locked.value,
    loading: loading.value,
    hasActiveSource: !!props.activeFileUrl && !!liveArt.value,
    noBrowser: props.noBrowser,
    playerError: playerError.value,
  });
});

const handleBack = () => {
  back(props.fallback);
};
</script>

<template>
  <template v-if="!isDesktop">
    <div
      v-if="!floating"
      aria-hidden="true"
      class="pointer-events-none absolute inset-x-0 top-0 z-30 h-20 bg-gradient-to-b from-black/40 via-black/10 to-transparent transition-opacity duration-200"
      :class="visible ? 'opacity-100' : 'opacity-0'"
    ></div>
    <button
      type="button"
      aria-label="返回"
      class="glass-player-back-btn grid h-10 w-10 place-items-center rounded-pill transition-opacity duration-200"
      :class="[
        floating
          ? 'fixed left-3 top-[calc(12px+env(safe-area-inset-top,0px))] z-40'
          : 'absolute left-3 top-[calc(12px+env(safe-area-inset-top,0px))] z-40',
        visible ? 'opacity-100' : 'pointer-events-none opacity-0',
      ]"
      :tabindex="visible ? 0 : -1"
      :aria-hidden="!visible"
      @click.stop="handleBack"
      @pointerdown.stop
      @touchstart.stop
    >
      <Icon name="material-symbols:chevron-left" size="24" class="-ml-0.5" />
    </button>
  </template>
</template>