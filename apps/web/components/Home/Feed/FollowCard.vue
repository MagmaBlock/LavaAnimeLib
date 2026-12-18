<template>
  <NuxtLink :to="to" class="block min-w-0" :aria-label="`${item.title}：${view.ctaText}`">
    <div
      class="surface-card flex h-full gap-2.5 rounded-card bg-[#F4F5F7] p-2.5 transition hover:bg-[#ECEEF1] dark:bg-zinc-800/80 dark:hover:bg-zinc-800 sm:gap-3"
    >
      <!-- 海报 -->
      <div class="w-14 shrink-0">
        <div
          class="surface-placeholder relative aspect-w-2 aspect-h-3 overflow-hidden rounded-control dark:bg-zinc-700"
        >
          <div class="absolute inset-0">
            <UniLazyImage :src="item.poster" :alt="item.title" />
          </div>
        </div>
      </div>

      <!-- 信息区 -->
      <div class="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
        <div class="min-w-0">
          <div
            class="truncate text-sm font-medium leading-5"
            :title="item.title"
          >
            {{ item.title }}
          </div>
          <div
            class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-4 text-gray-500 dark:text-gray-400"
          >
            <span class="min-w-0 break-words">{{ view.metaText }}</span>
            <span
              class="shrink-0 rounded-xs px-1.5 py-0.5 text-[11px] font-medium leading-4"
              :class="badgeClass"
            >
              {{ view.badgeText }}
            </span>
          </div>
        </div>

        <div class="space-y-1.5">
          <div
            v-if="view.percent !== null"
            class="flex items-center gap-1.5"
            :aria-label="`续播进度 ${view.percent}%`"
          >
            <div
              class="h-1 min-w-0 flex-1 overflow-hidden rounded-xs bg-black/10 dark:bg-white/10"
            >
              <div
                class="h-full rounded-xs bg-blue-600 dark:bg-blue-400"
                :style="{ width: `${view.percent}%` }"
              ></div>
            </div>
            <span
              class="shrink-0 text-[11px] font-medium leading-4 tabular-nums text-blue-600 dark:text-blue-400"
            >
              {{ view.percent }}%
            </span>
          </div>

          <span
            class="surface-control inline-flex max-w-full items-center gap-1 rounded-control px-2 py-1 text-[11px] font-medium leading-4 sm:text-xs"
            :class="ctaClass"
          >
            <Icon
              v-if="view.showPlayIcon"
              name="fluent:play-24-filled"
              width="11"
              height="11"
              class="shrink-0"
            />
            <span class="whitespace-nowrap">{{ view.ctaText }}</span>
            <Icon
              name="fluent:chevron-right-24-regular"
              width="12"
              height="12"
              class="shrink-0 opacity-60"
            />
          </span>
        </div>
      </div>
    </div>
  </NuxtLink>
</template>

<script setup lang="ts">
import type { FollowFeedAnimeItem } from "@lavaanime/shared";
import { buildFollowItemView } from "~/utils/follow-feed";

const props = defineProps<{
  item: FollowFeedAnimeItem;
}>();

const view = computed(() => buildFollowItemView(props.item));

const to = computed(() => ({
  name: "anime-la",
  params: { la: props.item.animeId },
  query: view.value.to.episode ? { episode: view.value.to.episode } : {},
}));

const badgeClass = computed(() => {
  if (view.value.badgeTone === "blue") {
    return "bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400";
  }
  if (view.value.badgeTone === "amber") {
    return "bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400";
  }
  return "bg-white/80 text-gray-600 dark:bg-zinc-700/70 dark:text-gray-300";
});

const ctaClass = computed(() =>
  view.value.ctaTone === "primary"
    ? "text-blue-600 dark:text-blue-400"
    : "text-gray-600 dark:text-gray-300"
);
</script>