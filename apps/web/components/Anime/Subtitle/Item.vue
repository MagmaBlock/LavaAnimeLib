<template>
  <button
    type="button"
    role="option"
    :aria-selected="active"
    :data-track-id="track.id"
    :data-track-name="track.name"
    class="flex w-full min-w-0 items-center gap-2 rounded-xs px-2.5 py-2 text-left transition-colors"
    :class="
      active
        ? 'bg-blue-600 text-white'
        : 'surface-control text-gray-800 dark:text-zinc-100'
    "
    @click="emit('select', track.id)"
  >
    <span
      v-if="active"
      class="flex h-4 w-4 shrink-0 items-center justify-center text-sm leading-none"
      aria-hidden="true"
    >
      ✓
    </span>
    <span
      v-else
      class="h-3.5 w-3.5 shrink-0 rounded-pill border border-current opacity-30"
      aria-hidden="true"
    ></span>
    <span class="min-w-0 flex-1">
      <span class="flex min-w-0 flex-wrap items-center gap-1">
        <span :class="[badgeBase, languageClass]">{{ track.languageLabel }}</span>
        <span v-if="track.group" :class="[badgeBase, mutedClass, 'max-w-[9rem] truncate']">
          {{ track.group }}
        </span>
        <span :class="[badgeBase, mutedClass]">{{ formatLabel }}</span>
        <span v-if="track.version" :class="[badgeBase, mutedClass]">{{ track.version }}</span>
        <span v-if="recommended" :class="[badgeBase, recommendClass]">推荐</span>
        <span v-if="track.sameGroup" :class="[badgeBase, sameGroupClass]">同组</span>
        <span v-else-if="track.group" :class="[badgeBase, differentGroupClass]">不同组</span>
        <span
          v-if="track.matchKind === 'offset'"
          :class="[badgeBase, recommendClass]"
          title="按 anime.episode_start 换算后与本话一致"
        >
          偏移匹配
        </span>
        <span
          v-else-if="track.matchKind === 'stem'"
          :class="[badgeBase, recommendClass]"
          title="字幕与视频文件名主干一致"
        >
          同源文件
        </span>
        <span v-if="showEpisode" :class="[badgeBase, mutedClass]">{{ episodeLabel }}</span>
      </span>
      <span
        class="mt-0.5 block truncate text-xs"
        :class="active ? 'text-white/75' : 'text-gray-500 dark:text-zinc-400'"
        :title="track.name"
      >
        {{ track.displayName }}
      </span>
    </span>
  </button>
</template>

<script setup lang="ts">
import type { SubtitleTrack } from "~/composables/subtitle-types";

const props = withDefaults(
  defineProps<{
    track: SubtitleTrack;
    active: boolean;
    recommended?: boolean;
    showEpisode?: boolean;
  }>(),
  {
    recommended: false,
    showEpisode: false,
  },
);

const emit = defineEmits<{
  select: [id: string];
}>();

const badgeBase =
  "inline-flex items-center rounded-xs px-1.5 py-0.5 text-[11px] font-medium leading-none";

const formatLabel = computed(() =>
  props.track.format === "unknown"
    ? "字幕"
    : props.track.format.toUpperCase(),
);

const episodeLabel = computed(() => {
  if (props.track.isSpecial) return "SP/特典";
  return props.track.episode ? `第 ${props.track.episode} 话` : "无集数";
});

const languageClass = computed(() =>
  props.active
    ? "bg-white/20 text-white"
    : "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-200",
);

const mutedClass = computed(() =>
  props.active
    ? "bg-white/15 text-white/90"
    : "bg-gray-200/80 text-gray-600 dark:bg-zinc-700 dark:text-zinc-300",
);

const sameGroupClass = computed(() =>
  props.active
    ? "bg-white/20 text-white"
    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200",
);

const differentGroupClass = computed(() =>
  props.active
    ? "bg-white/20 text-white"
    : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200",
);

const recommendClass = computed(() =>
  props.active
    ? "bg-white/20 text-white"
    : "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200",
);
</script>
