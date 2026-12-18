<template>
  <div class="min-w-0">
    <!-- 首次加载失败 -->
    <div
      v-if="error && !data"
      class="surface-card flex flex-col items-start justify-between gap-3 rounded-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/80 sm:flex-row sm:items-center"
    >
      <div class="min-w-0">
        <div class="text-sm font-medium">追番动态暂时加载失败</div>
        <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          可能是网络波动，可以点击重试，或先看看近期更新。
        </div>
      </div>
      <button
        type="button"
        class="surface-control shrink-0 rounded-control px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400"
        @click="emit('retry')"
      >
        重试
      </button>
    </div>

    <!-- 等高骨架 -->
    <div
      v-else-if="loading && !data"
      class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4"
    >
      <div
        v-for="n in skeletonCount"
        :key="n"
        class="surface-card flex gap-2.5 rounded-card bg-[#F4F5F7] p-2.5 dark:bg-zinc-800/80 sm:gap-3"
      >
        <div class="w-14 shrink-0">
          <div
            class="surface-placeholder relative aspect-w-2 aspect-h-3 overflow-hidden rounded-control dark:bg-zinc-700"
          ></div>
        </div>
        <div class="flex min-w-0 flex-1 flex-col justify-between gap-2 py-0.5">
          <div class="space-y-1.5">
            <div
              class="surface-placeholder h-4 w-3/4 rounded-xs dark:bg-zinc-700"
            ></div>
            <div
              class="surface-placeholder h-3 w-1/2 rounded-xs dark:bg-zinc-700"
            ></div>
          </div>
          <div
            class="surface-placeholder h-6 w-24 rounded-control dark:bg-zinc-700"
          ></div>
        </div>
      </div>
    </div>

    <!-- 未登录 / 登录态失效 -->
    <div
      v-else-if="!authenticated"
      class="surface-card flex flex-col items-start justify-between gap-3 rounded-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/80 sm:flex-row sm:items-center"
    >
      <div class="flex min-w-0 items-start gap-2.5">
        <Icon
          name="fluent:history-24-regular"
          width="18"
          height="18"
          class="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400"
        />
        <div class="min-w-0">
          <div class="text-sm font-medium">登录后查看追番动态与续播进度</div>
          <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            只统计「在看」的追番，单集看完 85% 就算看完。
          </div>
        </div>
      </div>
      <NuxtLink
        to="/auth/login"
        class="surface-control shrink-0 rounded-control px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400"
      >
        去登录
      </NuxtLink>
    </div>

    <!-- 零「在看」追番 -->
    <div
      v-else-if="!hasAnyItems"
      class="surface-card flex flex-col items-start justify-between gap-3 rounded-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/80 sm:flex-row sm:items-center"
    >
      <div class="flex min-w-0 items-start gap-2.5">
        <Icon
          name="fluent:bookmark-add-24-regular"
          width="18"
          height="18"
          class="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400"
        />
        <div class="min-w-0">
          <div class="text-sm font-medium">还没有「在看」的追番</div>
          <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            去番剧索引挑几部，加入「在看」后会出现在这里。
          </div>
        </div>
      </div>
      <NuxtLink
        to="/anime-index"
        class="surface-control shrink-0 rounded-control px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400"
      >
        去逛索引
      </NuxtLink>
    </div>

    <template v-else>
      <!-- 全部追平：紧凑一行 -->
      <div
        v-if="statusLine"
        class="surface-card flex items-center gap-2 rounded-card bg-[#F4F5F7] px-3 py-2.5 text-sm dark:bg-zinc-800/80"
      >
        <Icon
          name="fluent:checkmark-circle-24-regular"
          width="17"
          height="17"
          class="shrink-0 text-emerald-500"
        />
        <span class="min-w-0">{{ statusLine }}</span>
      </div>

      <!-- 主列表：整行对齐网格 -->
      <div
        v-if="visiblePrimary.length"
        class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4"
        :class="statusLine ? 'mt-3' : ''"
      >
        <HomeFeedFollowCard
          v-for="item in visiblePrimary"
          :key="item.animeId"
          :item="item"
        />
      </div>

      <!-- 展开后的已追平 / 暂无资源清单 -->
      <template v-if="showAll && buckets.caughtUp.length">
        <div class="mt-3">
          <div class="mb-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
            已追平 {{ buckets.caughtUp.length }} 部
          </div>
          <div
            class="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4"
          >
            <NuxtLink
              v-for="item in buckets.caughtUp"
              :key="item.animeId"
              :to="{ name: 'anime-la', params: { la: item.animeId } }"
              class="block min-w-0"
            >
              <div
                class="surface-card flex items-center gap-2.5 rounded-card bg-[#F4F5F7] p-2 transition hover:bg-[#ECEEF1] dark:bg-zinc-800/80 dark:hover:bg-zinc-800"
              >
                <div class="w-8 shrink-0">
                  <div
                    class="surface-placeholder relative aspect-w-2 aspect-h-3 overflow-hidden rounded-control dark:bg-zinc-700"
                  >
                    <div class="absolute inset-0">
                      <UniLazyImage :src="item.poster" :alt="item.title" />
                    </div>
                  </div>
                </div>
                <div class="min-w-0 flex-1">
                  <div
                    class="truncate text-xs font-medium leading-5"
                    :title="item.title"
                  >
                    {{ item.title }}
                  </div>
                  <div class="truncate text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                    {{
                      item.latestEpisode
                        ? `已更至第 ${item.latestEpisode} 话`
                        : "已追平"
                    }}
                  </div>
                </div>
                <Icon
                  name="fluent:checkmark-24-regular"
                  width="14"
                  height="14"
                  class="shrink-0 text-emerald-500"
                />
              </div>
            </NuxtLink>
          </div>
        </div>
      </template>

      <template v-if="showAll && buckets.empty.length">
        <div class="mt-3">
          <div class="mb-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
            暂无资源 {{ buckets.empty.length }} 部
          </div>
          <div
            class="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4"
          >
            <NuxtLink
              v-for="item in buckets.empty"
              :key="item.animeId"
              :to="{ name: 'anime-la', params: { la: item.animeId } }"
              class="block min-w-0"
            >
              <div
                class="surface-card flex items-center gap-2.5 rounded-card bg-[#F4F5F7] p-2 transition hover:bg-[#ECEEF1] dark:bg-zinc-800/80 dark:hover:bg-zinc-800"
              >
                <div class="w-8 shrink-0">
                  <div
                    class="surface-placeholder relative aspect-w-2 aspect-h-3 overflow-hidden rounded-control dark:bg-zinc-700"
                  >
                    <div class="absolute inset-0">
                      <UniLazyImage :src="item.poster" :alt="item.title" />
                    </div>
                  </div>
                </div>
                <div class="min-w-0 flex-1">
                  <div
                    class="truncate text-xs font-medium leading-5"
                    :title="item.title"
                  >
                    {{ item.title }}
                  </div>
                  <div class="truncate text-[11px] leading-4 text-gray-500 dark:text-gray-400">
                    站内暂无正片
                  </div>
                </div>
              </div>
            </NuxtLink>
          </div>
        </div>
      </template>

      <!-- 底部折叠条：收纳超出默认条数的剩余动态 + 已追平 / 暂无资源 -->
      <button
        v-if="foldSummary.hasFold"
        type="button"
        class="surface-control mt-3 flex w-full items-center justify-center gap-1 rounded-control px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300"
        :aria-expanded="showAll"
        @click="showAll = !showAll"
      >
        <span>{{ showAll ? "收起" : foldSummary.label }}</span>
        <Icon
          :name="
            showAll
              ? 'fluent:chevron-up-24-regular'
              : 'fluent:chevron-down-24-regular'
          "
          width="14"
          height="14"
          class="shrink-0 opacity-70"
        />
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useWindowSize } from "@vueuse/core";
import type { FollowFeedData } from "@lavaanime/shared";
import {
  buildFollowFoldSummary,
  buildFollowStatusLine,
  bucketFollowFeedItems,
  getFollowFeedLayout,
  getVisibleFollowItems,
  resolveViewportWidth,
} from "~/utils/follow-feed";

const props = withDefaults(
  defineProps<{
    data?: FollowFeedData | null;
    loading?: boolean;
    error?: boolean;
    isGuest?: boolean;
  }>(),
  { data: null, loading: false, error: false, isGuest: false }
);

const emit = defineEmits<{ retry: [] }>();

const { width } = useWindowSize();
const layout = computed(() =>
  getFollowFeedLayout(resolveViewportWidth(width.value))
);
const authenticated = computed(
  () => Boolean(props.data?.authenticated) && !props.isGuest
);
const buckets = computed(() => bucketFollowFeedItems(props.data?.items ?? []));
const hasAnyItems = computed(
  () =>
    buckets.value.primary.length > 0 ||
    buckets.value.caughtUp.length > 0 ||
    buckets.value.empty.length > 0
);
const statusLine = computed(() => buildFollowStatusLine(buckets.value));
const showAll = ref(false);

const skeletonCount = computed(() => Math.max(1, layout.value.limit));
const visiblePrimary = computed(() =>
  getVisibleFollowItems(buckets.value, {
    limit: layout.value.limit,
    showAll: showAll.value,
  })
);
// 折叠条始终按「收起状态」计算，保证展开后仍能点击「收起」
const collapsedVisibleCount = computed(() =>
  Math.min(buckets.value.primary.length, Math.max(0, layout.value.limit))
);
const foldSummary = computed(() =>
  buildFollowFoldSummary(buckets.value, collapsedVisibleCount.value)
);

watch(
  () => props.data,
  () => {
    showAll.value = false;
  }
);
</script>