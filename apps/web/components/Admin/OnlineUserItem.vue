<template>
  <div
    class="flex items-start gap-3 rounded-control px-3 py-3 transition-colors hover:bg-white dark:hover:bg-zinc-800/50"
  >
    <NAvatar
      round
      :size="36"
      :src="item.avatarUrl || '/Transparent_Akkarin.jpg'"
      class="shrink-0"
    />

    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="max-w-[10rem] truncate text-sm font-medium text-gray-800 dark:text-gray-200">
          {{ item.name }}
        </span>
        <span class="text-xs text-gray-400">#{{ item.userId }}</span>
        <NTag size="small" :bordered="false" :type="meta.type">{{ meta.label }}</NTag>
        <NTag v-if="item.isAdmin" size="small" :bordered="false" type="info">管理员</NTag>
        <span class="ml-auto text-xs text-gray-400">{{ lastSeenText }}</span>
      </div>

      <div v-if="item.playback" class="mt-2 flex items-center gap-3">
        <div class="h-14 w-10 shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-800">
          <UniLazyImage :src="item.playback.poster" :icon-size="14" />
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="truncate text-sm text-gray-700 dark:text-gray-300">
              {{ item.playback.title }}
            </span>
            <span v-if="episodeLabel" class="shrink-0 text-xs text-gray-400">
              {{ episodeLabel }}
            </span>
          </div>

          <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500 dark:text-gray-400">
            <span class="tabular-nums">{{ clockText }}</span>
            <span class="text-gray-300 dark:text-zinc-600">·</span>
            <span>{{ item.sessionCount }} 个标签页</span>
            <span v-if="item.deviceCount > 1">· {{ item.deviceCount }} 台设备</span>
          </div>

          <NProgress
            class="mt-1.5"
            type="line"
            :percentage="progress.percent"
            :height="4"
            :show-indicator="false"
            :border-radius="2"
          />
        </div>

        <NuxtLink :to="watchUrl" target="_blank" class="shrink-0">
          <NButton secondary size="small">打开</NButton>
        </NuxtLink>
      </div>

      <div
        v-else
        class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500 dark:text-gray-400"
      >
        <span>{{ item.pageLabel }}</span>
        <span class="text-gray-300 dark:text-zinc-600">·</span>
        <span>{{ item.sessionCount }} 个标签页</span>
        <span v-if="item.deviceCount > 1">· {{ item.deviceCount }} 台设备</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { NAvatar, NButton, NProgress, NTag } from "naive-ui";
import type { PresenceUserItem } from "@lavaanime/shared";
import {
  extrapolateProgress,
  formatClock,
  relativeTimeLabel,
  statusMeta,
} from "~/utils/presence";

const props = defineProps<{
  item: PresenceUserItem;
  now: number;
}>();

const meta = computed(() => statusMeta(props.item.status));

const progress = computed(() => {
  const playback = props.item.playback;
  if (!playback) return { currentTime: null, percent: 0 };
  return extrapolateProgress({
    currentTime: playback.currentTime,
    duration: playback.duration,
    playing: playback.playing,
    lastSeenAt: props.item.lastSeenAt,
    now: props.now,
  });
});

const clockText = computed(() => {
  const playback = props.item.playback;
  if (!playback) return "";
  return `${formatClock(progress.value.currentTime)} / ${formatClock(playback.duration)}`;
});

const episodeLabel = computed(() => {
  const episode = props.item.playback?.episode;
  return episode ? `第 ${episode} 话` : "";
});

const lastSeenText = computed(() =>
  relativeTimeLabel(props.item.lastSeenAt, props.now)
);

const watchUrl = computed(() => {
  const animeId = props.item.playback?.animeId;
  if (!animeId) return "/";
  const episode = props.item.playback?.episode;
  return {
    name: "anime-la",
    params: { la: animeId },
    query: episode ? { episode } : undefined,
  };
});
</script>
