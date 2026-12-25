<template>
  <div>
    <!-- 手机：仅一级页显示的底部悬浮大胶囊（支持按住横向拖动切换 Tab） -->
    <div
      v-if="showMobileTabBar"
      class="mobile-tabbar-dock pointer-events-none fixed inset-x-0 z-50 px-4 lg:hidden"
    >
      <div
        ref="pillRef"
        class="mobile-tabbar-pill pointer-events-auto relative mx-auto grid h-16 w-full max-w-[440px] select-none rounded-pill p-1.5"
        :class="[isAdmin ? 'grid-cols-5' : 'grid-cols-4', dragging ? 'is-dragging' : '']"
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerCancel"
        @lostpointercapture="handleLostPointerCapture"
        @click.capture="handleClickCapture"
        @dragstart.prevent
      >
        <div
          aria-hidden="true"
          class="mobile-tabbar-indicator pointer-events-none absolute bottom-1.5 left-1.5 top-1.5 rounded-pill"
          :class="dragging ? 'is-dragging' : ''"
          :style="indicatorStyle"
        ></div>
        <NavBarIcon
          v-for="(tab, index) in mobileTabs"
          :key="tab.name"
          :name="tab.name"
          :title="tab.title"
          :highlighted="previewIndex !== null ? previewIndex === index : null"
        >
          <Icon :name="tab.icon" />
        </NavBarIcon>
      </div>
    </div>
    <!-- 宽屏：左侧常驻导航栏 -->
    <div
      class="nav-desktop-sidebar hidden lg:flex flex-col w-[84px] h-full py-10 bg-zinc-50 dark:bg-zinc-900"
    >
      <!-- Logo -->
      <div class="grid place-items-center mb-8">
        <NuxtLink to="/">
          <img
            src="/icon.svg"
            alt="Logo"
            class="w-10 h-10 rounded-control active:brightness-90 active:scale-95 transition"
          />
        </NuxtLink>
      </div>
      <!-- 按钮容器 -->
      <div
        class="flex-1 flex flex-col z-50 select-none overflow-hidden"
      >
        <NScrollbar>
          <div class="grid grid-cols-1 gap-y-2">
            <NavBarIcon name="index" title="主页">
              <Icon name="fluent:home-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="search-value" title="搜索">
              <Icon name="fluent:search-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="anime-index" title="索引">
              <Icon name="fluent:collections-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="airing-schedule" title="新番">
              <Icon name="fluent:calendar-ltr-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="user" title="我的">
              <Icon name="fluent:library-24-regular" />
            </NavBarIcon>
            <NavBarIcon v-if="isAdmin" name="admin" title="后台">
              <Icon name="fluent:settings-24-regular" />
            </NavBarIcon>
          </div>
        </NScrollbar>
      </div>
      <!-- 底部按钮 -->
      <div class="grid place-items-center">
        <NavBarDarkModeBotton />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  computeActivePillStyle,
  computeActiveTabIndex,
  resolveNavigationMode,
  resolveTabDragTarget,
  shouldBeginTabDrag,
  shouldShowMobileTabBar,
} from "~/utils/mobile-nav";

interface MobileTab {
  name: string;
  title: string;
  icon: string;
}

const PILL_INSET_PX = 6;
const SETTLE_SAFETY_MS = 700;
const CLICK_SUPPRESS_MS = 250;

const route = useRoute();
const router = useRouter();
const userStore = useUser();
const isAdmin = computed(() => !!userStore.userInfo?.data?.permission?.admin);

const baseTabs: MobileTab[] = [
  { name: "index", title: "主页", icon: "fluent:home-24-regular" },
  { name: "search-value", title: "搜索", icon: "fluent:search-24-regular" },
  { name: "anime-index", title: "索引", icon: "fluent:collections-24-regular" },
  { name: "user", title: "我的", icon: "fluent:library-24-regular" },
];

const mobileTabs = computed<MobileTab[]>(() =>
  isAdmin.value
    ? [
        ...baseTabs,
        {
          name: "admin",
          title: "后台",
          icon: "fluent:settings-24-regular",
        },
      ]
    : baseTabs,
);

const showMobileTabBar = computed(() => shouldShowMobileTabBar(route));
const resolvedActiveIndex = computed(() =>
  computeActiveTabIndex(
    mobileTabs.value.map((tab) => tab.name),
    route,
  ),
);

const pillRef = ref<HTMLElement | null>(null);
const dragging = ref(false);
const dragOffsetPx = ref(0);
const previewIndex = ref<number | null>(null);
// 松手后先乐观落在目标槽位，等路由激活态追平再交还真实 activeIndex
const settlingIndex = ref<number | null>(null);

let pointerState: {
  pointerId: number;
  startX: number;
  startY: number;
  startIndex: number;
  dragging: boolean;
} | null = null;
let suppressClick = false;
let suppressTimer: ReturnType<typeof setTimeout> | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;

const effectiveActiveIndex = computed(
  () => settlingIndex.value ?? resolvedActiveIndex.value,
);

const activePillStyle = computed(() =>
  computeActivePillStyle(
    effectiveActiveIndex.value,
    mobileTabs.value.length,
    PILL_INSET_PX,
  ),
);

const indicatorStyle = computed(() => {
  const base = activePillStyle.value;
  if (dragging.value && previewIndex.value !== null) {
    return {
      width: base.width,
      opacity: "1",
      transform: `translate3d(${dragOffsetPx.value}px, 0, 0) scale(1.04)`,
    };
  }
  return base;
});

function clearSettleTimer() {
  if (settleTimer !== null) {
    clearTimeout(settleTimer);
    settleTimer = null;
  }
}

function clearSettling() {
  clearSettleTimer();
  settlingIndex.value = null;
}

function clearSuppressTimer() {
  if (suppressTimer !== null) {
    clearTimeout(suppressTimer);
    suppressTimer = null;
  }
}

function armClickSuppression() {
  suppressClick = true;
  clearSuppressTimer();
  suppressTimer = setTimeout(() => {
    suppressClick = false;
    suppressTimer = null;
  }, CLICK_SUPPRESS_MS);
}

function releasePointerCapture(pointerId: number) {
  const el = pillRef.value;
  if (!el || typeof el.hasPointerCapture !== "function") return;
  if (el.hasPointerCapture(pointerId)) {
    try {
      el.releasePointerCapture(pointerId);
    } catch {
      // 指针已释放时忽略
    }
  }
}

function resetPointerState(releaseCapture = true) {
  const state = pointerState;
  pointerState = null;
  dragging.value = false;
  previewIndex.value = null;
  dragOffsetPx.value = 0;
  if (releaseCapture && state) releasePointerCapture(state.pointerId);
}

function cancelDrag() {
  resetPointerState(true);
  suppressClick = false;
  clearSuppressTimer();
}

function handlePointerDown(event: PointerEvent) {
  if (pointerState) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (event.isPrimary === false) return;

  const rect = pillRef.value?.getBoundingClientRect();
  if (!rect || rect.width <= 0) return;

  const count = mobileTabs.value.length;
  const active = effectiveActiveIndex.value;
  const startIndex = active >= 0 && active < count ? active : 0;

  suppressClick = false;
  clearSuppressTimer();
  pointerState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startIndex,
    dragging: false,
  };
}

function handlePointerMove(event: PointerEvent) {
  const state = pointerState;
  if (!state || event.pointerId !== state.pointerId) return;

  const dx = event.clientX - state.startX;
  const dy = event.clientY - state.startY;

  if (!state.dragging) {
    if (!shouldBeginTabDrag(dx, dy)) return;
    state.dragging = true;
    dragging.value = true;
    armClickSuppression();
    try {
      pillRef.value?.setPointerCapture(event.pointerId);
    } catch {
      // 某些环境下 capture 失败仍可继续接收冒泡事件
    }
  }

  if (event.cancelable) event.preventDefault();

  const rect = pillRef.value?.getBoundingClientRect();
  const count = mobileTabs.value.length;
  if (!rect || rect.width <= 0 || count <= 0) return;

  const resolved = resolveTabDragTarget(
    state.startIndex,
    dx,
    rect.width,
    count,
    PILL_INSET_PX,
  );
  dragOffsetPx.value = resolved.offsetPx;
  previewIndex.value = resolved.targetIndex;
}

function handlePointerUp(event: PointerEvent) {
  const state = pointerState;
  if (!state || event.pointerId !== state.pointerId) return;

  const wasDragging = state.dragging;
  const targetIndex = previewIndex.value;
  const startIndex = state.startIndex;
  const pointerId = state.pointerId;

  resetPointerState(true);

  // 未进入拖动：不拦截 click，让原有 NuxtLink 点击/键盘逻辑原样完成导航
  if (!wasDragging) return;

  armClickSuppression();

  if (targetIndex === null || targetIndex === startIndex) {
    // 弹回起手槽位；阻止松手时触发的 click 重复导航
    return;
  }

  const tab = mobileTabs.value[targetIndex];
  if (!tab) return;

  settlingIndex.value = targetIndex;
  clearSettleTimer();
  settleTimer = setTimeout(() => {
    if (settlingIndex.value === targetIndex) settlingIndex.value = null;
    settleTimer = null;
  }, SETTLE_SAFETY_MS);

  const targetRoute = { name: tab.name };
  if (resolveNavigationMode(route, targetRoute) === "replace") {
    router.replace(targetRoute).catch(() => {});
  } else {
    router.push(targetRoute).catch(() => {});
  }
}

function handlePointerCancel(event: PointerEvent) {
  if (!pointerState || event.pointerId !== pointerState.pointerId) return;
  cancelDrag();
}

function handleLostPointerCapture(event: PointerEvent) {
  if (!pointerState || event.pointerId !== pointerState.pointerId) return;
  // lostpointercapture 会从子链接（触摸隐式捕获目标）冒泡上来；
  // 只处理胶囊容器自身丢失显式捕获，避免接管 pointer capture 的瞬间误取消拖动。
  if (event.target !== pillRef.value) return;
  const pointerId = event.pointerId;
  cancelDrag();
  releasePointerCapture(pointerId);
}

function handleClickCapture(event: MouseEvent) {
  if (!suppressClick) return;
  event.preventDefault();
  event.stopPropagation();
  suppressClick = false;
  clearSuppressTimer();
}

watch(resolvedActiveIndex, (index) => {
  if (settlingIndex.value !== null && settlingIndex.value === index) {
    clearSettling();
  }
});

watch(
  () => mobileTabs.value.length,
  () => {
    cancelDrag();
    clearSettling();
  },
);

watch(
  () => route.fullPath,
  () => {
    cancelDrag();
  },
);

onBeforeUnmount(() => {
  cancelDrag();
  clearSettling();
});
</script>