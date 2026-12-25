<template>
  <section class="px-4 pt-4 text-gray-900 sm:px-0 sm:pt-0 dark:text-gray-100">
    <!-- 有 token 时先等高骨架，等 follow-feed 返回后一次性设定默认 Tab，杜绝闪烁 -->
    <template v-if="!initialized">
      <div class="mb-3 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div
          class="surface-placeholder h-10 w-full rounded-control dark:bg-zinc-700 lg:w-[336px]"
        ></div>
        <div class="flex items-center justify-between gap-3">
          <div
            class="surface-placeholder h-6 w-28 rounded-control dark:bg-zinc-700"
          ></div>
          <div
            class="surface-placeholder h-6 w-24 rounded-control dark:bg-zinc-700"
          ></div>
        </div>
      </div>
      <HomeFeedFollowPanel :data="null" :loading="true" :error="false" :is-guest="false" />
    </template>

    <template v-else>
      <!-- 统一顶栏：左三分段切换 + 右上下文控件与「完整时间表 >」 -->
      <div class="mb-3 flex flex-col gap-2.5">
        <div
          class="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-3"
        >
          <div
            class="grid w-full grid-cols-3 gap-1 rounded-control bg-[#ECEEF1] p-1 dark:bg-zinc-800 lg:inline-flex lg:w-auto lg:self-start"
            role="tablist"
            aria-label="首页内容切换"
          >
            <button
              v-for="tab in HOME_FEED_TABS"
              :key="tab.key"
              type="button"
              role="tab"
              :aria-selected="activeTab === tab.key"
              :data-home-tab="tab.key"
              class="flex select-none items-center justify-center gap-1 whitespace-nowrap rounded-control px-1.5 py-1.5 text-[13px] transition-colors sm:px-3 sm:text-sm"
              :class="
                activeTab === tab.key
                  ? 'bg-white font-medium text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                  : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              "
              @click="selectTab(tab.key)"
            >
              <span>{{ tab.label }}</span>
              <span
                v-if="tab.key === 'follow' && unreadBadge"
                class="rounded-xs bg-blue-600 px-1 text-[11px] font-medium leading-[17px] tabular-nums text-white"
              >
                {{ unreadBadge }}
              </span>
              <span
                v-if="tab.key === 'today' && todayPendingCount > 0"
                class="h-1.5 w-1.5 rounded-pill bg-red-500"
                aria-label="今日有待更新"
              ></span>
            </button>
          </div>

          <div class="flex items-center justify-between gap-3 lg:justify-end">
            <div
              class="flex min-h-7 min-w-0 items-center text-xs text-gray-500 dark:text-gray-400"
            >
              <label
                v-if="activeTab === 'recent'"
                class="flex cursor-pointer select-none items-center gap-2 text-sm text-gray-600 dark:text-gray-300"
                @click.prevent="toggleIgnoreDuplicate"
              >
                <NSwitch :value="recentIgnoreDuplicate" size="small" />
                <span class="whitespace-nowrap">忽略重复集数</span>
              </label>
              <span v-else-if="activeTab === 'follow'" class="truncate">
                {{ followSummary }}
              </span>
              <span v-else class="truncate">{{ todaySummary }}</span>
            </div>

            <span
              class="hidden h-4 w-px shrink-0 bg-gray-200 dark:bg-zinc-700 lg:block"
            ></span>

            <NuxtLink
              to="/airing-schedule"
              class="inline-flex shrink-0 items-center gap-1 py-1 text-sm text-gray-600 transition hover:text-blue-600 dark:text-gray-300 dark:hover:text-blue-400"
            >
              <Icon name="fluent:calendar-ltr-24-regular" width="15" height="15" />
              <span>完整时间表</span>
              <Icon
                name="fluent:chevron-right-24-regular"
                width="13"
                height="13"
                class="opacity-60"
              />
            </NuxtLink>
          </div>
        </div>
      </div>

      <!-- 非激活 Tab 不渲染 DOM，首次激活才请求；数据保存在本组件内存中 -->
      <HomeFeedFollowPanel
        v-if="activeTab === 'follow'"
        :data="followData"
        :loading="followLoading"
        :error="followError"
        :is-guest="!followData?.authenticated"
        @retry="retryFollow"
      />
      <HomeRecentUpdate
        v-else-if="activeTab === 'recent'"
        :data="recentRecords"
        :loading="recentLoading"
        :error="recentError"
        @retry="loadRecent"
      />
      <HomeFeedTodayPanel
        v-else
        :data="todayData"
        :loading="todayLoading"
        :error="todayError"
        @retry="loadToday"
      />
    </template>
  </section>
</template>

<script setup lang="ts">
import type { AiringScheduleData, FollowFeedData } from "@lavaanime/shared";
import {
  HOME_FEED_TABS,
  formatFollowHeaderSummary,
  formatTodayHeaderSummary,
  getStoredHomeFeedTab,
  resolveDefaultHomeFeedTab,
  setStoredHomeFeedTab,
  type HomeFeedTab,
} from "~/utils/follow-feed";
import { getToken } from "~/utils/token";

const activeTab = ref<HomeFeedTab | null>(null);
const initialized = ref(false);
const followData = ref<FollowFeedData | null>(null);
const followLoading = ref(false);
const followError = ref(false);

const recentRecords = ref<any[]>([]);
const recentLoading = ref(false);
const recentError = ref(false);
const recentLoaded = ref(false);
const recentIgnoreDuplicate = ref(true);

const todayData = ref<AiringScheduleData | null>(null);
const todayLoading = ref(false);
const todayError = ref(false);
const todayLoaded = ref(false);

let followSeq = 0;
let recentSeq = 0;
let todaySeq = 0;

const unreadCount = computed(() =>
  followData.value?.authenticated ? followData.value.counts.unread : 0
);
const todayPendingCount = computed(() =>
  followData.value?.authenticated ? followData.value.counts.todayPending : 0
);
const unreadBadge = computed(() =>
  unreadCount.value > 99 ? "99+" : unreadCount.value > 0 ? String(unreadCount.value) : ""
);
const followSummary = computed(() => formatFollowHeaderSummary(followData.value));
const todaySummary = computed(() => formatTodayHeaderSummary(todayData.value));

async function requestFollowFeed(): Promise<FollowFeedData | null> {
  const seq = ++followSeq;
  followLoading.value = true;
  try {
    const result = await api.get("/v2/anime/follow-feed/get", {
      noCatch: true,
    } as any);
    if (seq !== followSeq) return null;
    if (result.data?.code === 200) {
      return (result.data.data ?? null) as FollowFeedData | null;
    }
    return null;
  } catch (error) {
    console.error("获取追番动态失败", error);
    return null;
  } finally {
    if (seq === followSeq) followLoading.value = false;
  }
}

async function loadRecent(): Promise<void> {
  const seq = ++recentSeq;
  recentLoading.value = true;
  recentError.value = false;
  try {
    const result = await api.get("/v2/anime/recent-update/get", {
      params: {
        take: 36,
        ignoreDuplicate: recentIgnoreDuplicate.value,
      },
      noCatch: true,
    } as any);
    if (seq !== recentSeq) return;
    if (result.data?.code === 200) {
      recentRecords.value = result.data.data ?? [];
      recentLoaded.value = true;
    } else {
      recentError.value = true;
    }
  } catch (error) {
    if (seq !== recentSeq) return;
    console.error("获取近期更新失败", error);
    recentError.value = true;
  } finally {
    if (seq === recentSeq) recentLoading.value = false;
  }
}

async function loadToday(): Promise<void> {
  const seq = ++todaySeq;
  todayLoading.value = true;
  todayError.value = false;
  try {
    const result = await api.get("/v2/anime/airing-schedule/get", {
      params: { scope: "site" },
      noCatch: true,
    } as any);
    if (seq !== todaySeq) return;
    if (result.data?.code === 200) {
      todayData.value = (result.data.data ?? null) as AiringScheduleData | null;
      todayLoaded.value = true;
    } else {
      todayError.value = true;
    }
  } catch (error) {
    if (seq !== todaySeq) return;
    console.error("获取今日新番失败", error);
    todayError.value = true;
  } finally {
    if (seq === todaySeq) todayLoading.value = false;
  }
}

function ensureTabData(tab: HomeFeedTab): void {
  if (tab === "recent" && !recentLoaded.value && !recentLoading.value) {
    void loadRecent();
  }
  if (tab === "today" && !todayLoaded.value && !todayLoading.value) {
    void loadToday();
  }
}

async function initialize(): Promise<void> {
  const token = getToken();
  const storedTab = getStoredHomeFeedTab();

  if (!token) {
    activeTab.value =
      storedTab ??
      resolveDefaultHomeFeedTab({
        hasToken: false,
        authenticated: false,
        counts: null,
      });
    initialized.value = true;
    ensureTabData(activeTab.value);
    return;
  }

  followLoading.value = true;
  followError.value = false;
  const data = await requestFollowFeed();
  if (data) {
    followData.value = data;
  } else {
    followError.value = true;
  }

  const authenticated = Boolean(data?.authenticated);
  const defaultTab = resolveDefaultHomeFeedTab({
    hasToken: true,
    authenticated,
    counts: data?.counts ?? null,
  });
  // 接口失败固定回退「全站近期更新」，即使本次会话之前手动选过追番动态
  activeTab.value = data ? storedTab ?? defaultTab : "recent";
  initialized.value = true;
  ensureTabData(activeTab.value);
}

function selectTab(tab: HomeFeedTab): void {
  if (activeTab.value === tab) return;
  activeTab.value = tab;
  setStoredHomeFeedTab(tab);
  ensureTabData(tab);
}

function toggleIgnoreDuplicate(): void {
  recentIgnoreDuplicate.value = !recentIgnoreDuplicate.value;
}

async function retryFollow(): Promise<void> {
  if (followLoading.value) return;
  followError.value = false;
  const data = await requestFollowFeed();
  if (data) {
    followData.value = data;
    followError.value = false;
  } else {
    followError.value = true;
  }
}

watch(recentIgnoreDuplicate, () => {
  if (!initialized.value || activeTab.value !== "recent") return;
  recentLoaded.value = false;
  void loadRecent();
});

onMounted(() => {
  void initialize();
});
</script>