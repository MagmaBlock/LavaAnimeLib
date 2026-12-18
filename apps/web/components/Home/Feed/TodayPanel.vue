<template>
  <div class="min-w-0">
    <!-- 加载失败 -->
    <div
      v-if="error && !data"
      class="surface-card flex flex-col items-start justify-between gap-3 rounded-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/80 sm:flex-row sm:items-center"
    >
      <div class="min-w-0">
        <div class="text-sm font-medium">今日新番暂时加载失败</div>
        <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          可以点击重试，或前往完整时间表查看今日放送。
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

    <!-- 骨架 -->
    <template v-else-if="loading && !data">
      <div
        v-if="layout.horizontal"
        class="-mx-4 flex gap-2.5 overflow-hidden px-4"
      >
        <div
          v-for="n in 4"
          :key="n"
          class="surface-card w-[136px] shrink-0 rounded-card bg-[#F4F5F7] p-2 dark:bg-zinc-800/80"
        >
          <div
            class="surface-placeholder relative aspect-w-2 aspect-h-3 w-full overflow-hidden rounded-control dark:bg-zinc-700"
          ></div>
          <div
            class="surface-placeholder mt-2 h-4 w-3/4 rounded-xs dark:bg-zinc-700"
          ></div>
          <div
            class="surface-placeholder mt-1.5 h-3 w-1/2 rounded-xs dark:bg-zinc-700"
          ></div>
        </div>
      </div>
      <div v-else class="grid grid-cols-3 gap-3 md:grid-cols-4 xl:grid-cols-5">
        <div
          v-for="n in skeletonCount"
          :key="n"
          class="surface-card rounded-card bg-[#F4F5F7] p-2 dark:bg-zinc-800/80"
        >
          <div
            class="surface-placeholder relative aspect-w-2 aspect-h-3 w-full overflow-hidden rounded-control dark:bg-zinc-700"
          ></div>
          <div
            class="surface-placeholder mt-2 h-4 w-3/4 rounded-xs dark:bg-zinc-700"
          ></div>
          <div
            class="surface-placeholder mt-1.5 h-3 w-1/2 rounded-xs dark:bg-zinc-700"
          ></div>
        </div>
      </div>
    </template>

    <!-- 今日暂无站内新番 -->
    <div
      v-else-if="!items.length"
      class="surface-card flex flex-col items-start justify-between gap-3 rounded-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/80 sm:flex-row sm:items-center"
    >
      <div class="min-w-0">
        <div class="text-sm font-medium">今天站内没有可看的新番</div>
        <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          可以看看本周其他日子的放送安排。
        </div>
      </div>
      <NuxtLink
        to="/airing-schedule"
        class="surface-control shrink-0 rounded-control px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400"
      >
        完整时间表
      </NuxtLink>
    </div>

    <template v-else>
      <!-- 手机端：横向滑动不截断 -->
      <div
        v-if="layout.horizontal"
        class="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div
          v-for="item in items"
          :key="itemKey(item)"
          class="w-[136px] shrink-0 snap-start"
        >
          <AiringScheduleCard :item="item" />
        </div>
      </div>

      <!-- ≥sm：整行对齐网格（列数 × 2 行），默认不孤卡 -->
      <template v-else>
        <div class="grid grid-cols-3 gap-3 md:grid-cols-4 xl:grid-cols-5">
          <AiringScheduleCard
            v-for="item in visibleItems"
            :key="itemKey(item)"
            :item="item"
          />
        </div>
        <button
          v-if="foldLabel"
          type="button"
          class="surface-control mt-3 flex w-full items-center justify-center gap-1 rounded-control px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300"
          :aria-expanded="showAll"
          @click="showAll = !showAll"
        >
          <span>{{ showAll ? "收起" : foldLabel }}</span>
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
    </template>
  </div>
</template>

<script setup lang="ts">
import { useWindowSize } from "@vueuse/core";
import type { AiringScheduleData, AiringScheduleItem } from "@lavaanime/shared";
import {
  buildTodayFoldLabel,
  getTodayScheduleLayout,
  getTodaySiteItems,
  getTodayVisibleItems,
  resolveViewportWidth,
} from "~/utils/follow-feed";

const props = withDefaults(
  defineProps<{
    data?: AiringScheduleData | null;
    loading?: boolean;
    error?: boolean;
  }>(),
  { data: null, loading: false, error: false }
);

const emit = defineEmits<{ retry: [] }>();

const { width } = useWindowSize();
const layout = computed(() =>
  getTodayScheduleLayout(resolveViewportWidth(width.value))
);
const items = computed(() => getTodaySiteItems(props.data));
const showAll = ref(false);
const skeletonCount = computed(() => Math.max(1, layout.value.limit || 10));
const visibleItems = computed(() =>
  getTodayVisibleItems(items.value, layout.value, showAll.value)
);
const foldLabel = computed(() => buildTodayFoldLabel(items.value.length, layout.value));

function itemKey(item: AiringScheduleItem): string {
  return `${item.inSite ? "site" : "bgm"}-${item.animeId ?? item.bgmid ?? item.name}`;
}

watch(
  () => props.data,
  () => {
    showAll.value = false;
  }
);
</script>