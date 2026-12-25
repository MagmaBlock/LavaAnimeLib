<template>
  <section class="min-w-0">
    <!-- 分区标题 -->
    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="text-lg font-medium">我的追番</h2>
      <NButton
        secondary
        round
        size="small"
        :disabled="activeState.loading"
        aria-label="刷新我的追番"
        @click="refresh"
      >
        <template #icon>
          <Icon
            name="material-symbols:refresh"
            :class="activeState.loading ? 'animate-spin' : ''"
          />
        </template>
      </NButton>
    </div>

    <!-- 追番状态分段切换 -->
    <div
      class="relative mb-4 flex w-full items-center rounded-card bg-[#ECEEF1] p-1 dark:bg-zinc-800 lg:max-w-md"
      role="tablist"
      aria-label="追番状态"
    >
      <span
        aria-hidden="true"
        class="pointer-events-none absolute bottom-1 left-1 top-1 rounded-control bg-white shadow-sm dark:bg-zinc-700"
        :style="indicatorStyle"
      ></span>
      <button
        v-for="tab in tabs"
        :key="tab.value"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.value"
        :data-follow-tab="tab.value"
        class="relative z-10 flex flex-1 select-none items-center justify-center gap-1 whitespace-nowrap rounded-control px-2 py-1.5 text-sm transition-colors sm:px-3"
        :class="
          activeTab === tab.value
            ? 'font-medium text-gray-900 dark:text-zinc-100'
            : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        "
        @click="goToTab(tab.value)"
      >
        <span>{{ tab.label }}</span>
        <span
          v-if="followTotals[tab.value] !== undefined"
          class="text-xs font-normal opacity-60"
        >
          ({{ followTotals[tab.value] }})
        </span>
      </button>
    </div>

    <!-- 三 Tab 独立面板横向滑轨 -->
    <div
      ref="viewportRef"
      class="overflow-hidden touch-pan-y"
      data-follow-viewport
      :style="viewportStyle"
    >
      <div
        ref="trackRef"
        class="flex items-start"
        data-follow-track
        :style="trackStyle"
      >
        <div
          v-for="tab in tabs"
          :key="tab.value"
          :ref="(el) => setPanelRef(tab.value, el)"
          class="w-full min-w-0 shrink-0"
          :data-follow-panel="tab.value"
          :data-active="activeTab === tab.value ? 'true' : 'false'"
          :aria-hidden="activeTab !== tab.value"
          :inert="activeTab !== tab.value"
        >
          <ContainerAnimeCard
            v-if="!tabStates[tab.value].failed"
            :animes="panelAnimes(tab.value)"
            size="full"
            :loading="tabStates[tab.value].loading"
          />
          <div
            v-else
            class="surface-card bg-[#F4F5F7] py-8 dark:bg-zinc-800/80 rounded-card"
          >
            <n-result
              class="my-0"
              status="404"
              title="获取失败"
              description="未能连接到人类所在的世界..."
            ></n-result>
          </div>

          <div
            v-if="
              !tabStates[tab.value].failed && totalPagesFor(tab.value) > 1
            "
            class="mt-5 flex justify-center"
          >
            <n-pagination
              :page="tabStates[tab.value].page"
              :page-count="totalPagesFor(tab.value)"
              @update:page="(page) => changePage(tab.value, page)"
            />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { usePreferredReducedMotion } from "@vueuse/core";
import {
  resolveDragOffset,
  resolveSwipeAxis,
  resolveSwipeTargetIndex,
  resolveSwipeVelocity,
  resolveTrackOffset,
  SWIPE_PANEL_GAP,
} from "~/utils/follow-swipe";

const tabs = [
  { value: 0, label: "想看" },
  { value: 1, label: "在看" },
  { value: 2, label: "看过" },
];

const DEFAULT_TAB = 1;
const SWIPE_TRANSITION = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)";

// 计算每页的尺寸, 以此让分页在所有尺寸的设备上都是刚好满行
let pageSize = 6 * 3; // 六行, 每行三个
function calPageSize() {
  let width = window.innerWidth;
  if (width >= 640) pageSize = 5 * 4; // 五行, 每行四个
  if (width >= 768) pageSize = 4 * 5; // 四行, 每行五个
  if (width >= 1024) pageSize = 3 * 7; // 三行, 每行七个
  if (width >= 1280) pageSize = 3 * 8; // 三行, 每行八个
  if (width >= 1536) pageSize = 2 * 10; // 二行, 每行十个
}
calPageSize();

const activeTab = ref(DEFAULT_TAB);
const followTotals = ref({});
const tabStates = reactive(
  Object.fromEntries(
    tabs.map((tab) => [
      tab.value,
      {
        items: [],
        page: 1,
        loading: false,
        loaded: false,
        failed: false,
        requestSeq: 0,
      },
    ]),
  ),
);
const activeState = computed(() => tabStates[activeTab.value]);

async function getFollowTotal() {
  try {
    let result = await api.get("/v2/anime/follow/total");
    if (result.data.code === 200) {
      followTotals.value = result.data.data;
    }
  } catch (error) {
    // 数量获取失败时保留旧值，不影响追番列表
  }
}

async function loadFollow(status, page) {
  const state = tabStates[status];
  if (!state) return;
  const seq = ++state.requestSeq;
  state.loading = true;
  state.failed = false;
  try {
    const result = await api.post("/v2/anime/follow/list", {
      status: [status],
      page,
      pageSize,
    });
    if (seq !== state.requestSeq) return;
    if (result.data?.code === 200) {
      const rows = Array.isArray(result.data.data) ? result.data.data : [];
      state.items = rows.map((follow) => follow.anime).filter(Boolean);
      state.page = page;
      state.loaded = true;
      state.failed = false;
    } else {
      state.failed = true;
    }
  } catch (error) {
    if (seq !== state.requestSeq) return;
    state.failed = true;
  } finally {
    if (seq === state.requestSeq) state.loading = false;
  }
}

function ensureTabLoaded(status) {
  const state = tabStates[status];
  if (!state || state.loading || state.loaded) return;
  loadFollow(status, state.page);
}

function panelAnimes(status) {
  const state = tabStates[status];
  if (!state.loaded && !state.items.length) return null;
  return state.items;
}

function totalPagesFor(status) {
  return Math.ceil((followTotals.value[status] ?? 0) / pageSize);
}

function changePage(status, page) {
  const state = tabStates[status];
  if (!state || page === state.page) return;
  state.page = page;
  loadFollow(status, page);
}

function goToTab(status) {
  if (status === activeTab.value) return;
  dragOffset.value = 0;
  activeTab.value = status;
  ensureTabLoaded(status);
}

function refresh() {
  getFollowTotal();
  const status = activeTab.value;
  loadFollow(status, tabStates[status].page);
}

// 容器尺寸 / 面板高度测量
const viewportRef = ref(null);
const trackRef = ref(null);
const containerWidth = ref(0);
const panelHeights = reactive({});
const panelRefs = new Map();
let resizeObserver = null;

function updateSizes() {
  if (viewportRef.value) {
    containerWidth.value = viewportRef.value.clientWidth;
  }
  panelRefs.forEach((el, status) => {
    panelHeights[status] = el.getBoundingClientRect().height;
  });
}

function setPanelRef(status, el) {
  const previous = panelRefs.get(status);
  if (el) {
    panelRefs.set(status, el);
    resizeObserver?.observe(el);
  } else {
    if (previous) resizeObserver?.unobserve(previous);
    panelRefs.delete(status);
  }
}

// 手势与过渡状态
const dragOffset = ref(0);
const isDragging = ref(false);
const reducedMotion = usePreferredReducedMotion();
const isReducedMotion = computed(() => reducedMotion.value === "reduce");

const trackX = computed(
  () =>
    resolveTrackOffset(
      activeTab.value,
      containerWidth.value,
      SWIPE_PANEL_GAP,
    ) + dragOffset.value,
);
const trackStyle = computed(() => ({
  transform: `translate3d(${trackX.value}px, 0, 0)`,
  gap: `${SWIPE_PANEL_GAP}px`,
  transition:
    isDragging.value || isReducedMotion.value ? "none" : SWIPE_TRANSITION,
}));
const viewportStyle = computed(() => {
  const height = panelHeights[activeTab.value];
  return {
    height: typeof height === "number" ? `${height}px` : "auto",
    transition: isReducedMotion.value
      ? "none"
      : "height 260ms cubic-bezier(0.22, 1, 0.36, 1)",
  };
});
const indicatorStyle = computed(() => ({
  width: "calc((100% - 0.5rem) / 3)",
  transform: `translate3d(${activeTab.value * 100}%, 0, 0)`,
  transition: isReducedMotion.value
    ? "none"
    : "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)",
}));

let gesture = null;
let suppressClick = false;
let suppressClickTimer = null;

function clearClickSuppression() {
  suppressClick = false;
  if (suppressClickTimer) {
    clearTimeout(suppressClickTimer);
    suppressClickTimer = null;
  }
}

function markClickSuppression() {
  suppressClick = true;
  if (suppressClickTimer) clearTimeout(suppressClickTimer);
  suppressClickTimer = setTimeout(() => {
    suppressClick = false;
    suppressClickTimer = null;
  }, 400);
}

function findTouch(touchList, id) {
  for (const touch of touchList) {
    if (touch.identifier === id) return touch;
  }
  return null;
}

function onTouchStart(event) {
  if (gesture || event.touches.length > 1) return;
  const touch = event.changedTouches[0] || event.touches[0];
  if (!touch) return;
  clearClickSuppression();
  const now = performance.now();
  gesture = {
    id: touch.identifier,
    startX: touch.clientX,
    startY: touch.clientY,
    axis: null,
    samples: [{ x: touch.clientX, t: now }],
  };
}

function onTouchMove(event) {
  if (!gesture) return;
  const touch = findTouch(event.touches, gesture.id);
  if (!touch) return;
  const dx = touch.clientX - gesture.startX;
  const dy = touch.clientY - gesture.startY;

  if (!gesture.axis) {
    const axis = resolveSwipeAxis(dx, dy);
    if (!axis) return;
    gesture.axis = axis;
    if (axis === "horizontal") {
      isDragging.value = true;
      markClickSuppression();
    } else {
      return;
    }
  }
  if (gesture.axis !== "horizontal") return;

  if (event.cancelable) event.preventDefault();
  const now = performance.now();
  gesture.samples.push({ x: touch.clientX, t: now });
  if (gesture.samples.length > 12) gesture.samples.shift();
  dragOffset.value = resolveDragOffset(
    dx,
    activeTab.value,
    tabs.length,
    containerWidth.value,
  );
}

function finishGesture(event, cancelled) {
  if (!gesture) return;
  const ended = [...event.changedTouches].some(
    (touch) => touch.identifier === gesture.id,
  );
  if (!ended) return;

  const tracked = gesture;
  gesture = null;
  if (tracked.axis !== "horizontal") return;

  const endTouch = findTouch(event.changedTouches, tracked.id);
  if (!cancelled && endTouch) {
    const now = performance.now();
    const lastSample = tracked.samples[tracked.samples.length - 1];
    if (lastSample.x !== endTouch.clientX) {
      tracked.samples.push({ x: endTouch.clientX, t: now });
    }
  }

  const velocity = cancelled
    ? 0
    : resolveSwipeVelocity(tracked.samples, performance.now());
  const width = containerWidth.value || viewportRef.value?.clientWidth || 0;
  const target = resolveSwipeTargetIndex({
    index: activeTab.value,
    tabCount: tabs.length,
    offset: dragOffset.value,
    velocity,
    containerWidth: width,
  });

  isDragging.value = false;
  dragOffset.value = 0;
  if (target !== activeTab.value) {
    activeTab.value = target;
    ensureTabLoaded(target);
  }
}

function onTouchEnd(event) {
  finishGesture(event, false);
}

function onTouchCancel(event) {
  finishGesture(event, true);
}

function onViewportClickCapture(event) {
  if (!suppressClick) return;
  clearClickSuppression();
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

let viewportEl = null;

onMounted(() => {
  updateSizes();
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const target = entry.target;
      if (target === viewportRef.value) {
        containerWidth.value = target.clientWidth;
        continue;
      }
      const status = Number(target.getAttribute("data-follow-panel"));
      if (Number.isFinite(status)) {
        panelHeights[status] = target.getBoundingClientRect().height;
      }
    }
  });
  if (viewportRef.value) resizeObserver.observe(viewportRef.value);
  panelRefs.forEach((el) => resizeObserver.observe(el));
  window.addEventListener("resize", updateSizes);

  viewportEl = viewportRef.value;
  if (viewportEl) {
    viewportEl.addEventListener("touchstart", onTouchStart, { passive: true });
    viewportEl.addEventListener("touchmove", onTouchMove, { passive: false });
    viewportEl.addEventListener("touchend", onTouchEnd, { passive: true });
    viewportEl.addEventListener("touchcancel", onTouchCancel, {
      passive: true,
    });
    viewportEl.addEventListener("click", onViewportClickCapture, true);
  }

  getFollowTotal();
  ensureTabLoaded(activeTab.value);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  window.removeEventListener("resize", updateSizes);
  if (viewportEl) {
    viewportEl.removeEventListener("touchstart", onTouchStart);
    viewportEl.removeEventListener("touchmove", onTouchMove);
    viewportEl.removeEventListener("touchend", onTouchEnd);
    viewportEl.removeEventListener("touchcancel", onTouchCancel);
    viewportEl.removeEventListener("click", onViewportClickCapture, true);
  }
  clearClickSuppression();
  for (const state of Object.values(tabStates)) {
    state.requestSeq++;
  }
});
</script>
