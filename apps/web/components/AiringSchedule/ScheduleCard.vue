<template>
  <component
    :is="linkComponent"
    v-bind="linkProps"
    class="block min-w-0"
    :class="item.inSite ? '' : 'opacity-80 transition hover:opacity-100'"
  >
    <div
      class="surface-card flex h-full flex-col gap-2 bg-[#F4F5F7] p-2 transition hover:bg-[#ECEEF1] dark:bg-zinc-800/80 dark:hover:bg-zinc-800 rounded-card"
    >
      <div
        class="surface-placeholder relative aspect-w-2 aspect-h-3 w-full overflow-hidden rounded-control dark:bg-zinc-700"
      >
        <div class="absolute inset-0">
          <UniLazyImage :src="item.poster" :alt="item.name" />
        </div>
      </div>

      <div class="flex min-w-0 flex-1 flex-col gap-1.5 px-0.5">
        <NEllipsis
          :line-clamp="2"
          class="min-h-10 text-sm font-medium leading-5"
          :class="item.inSite ? '' : 'text-gray-500 dark:text-gray-400'"
          :title="item.name"
        >
          {{ item.name }}
        </NEllipsis>

        <div class="flex flex-wrap items-center gap-1 text-[11px] leading-4">
          <span
            v-if="item.updatedToday"
            class="rounded-xs bg-blue-50 px-1.5 py-0.5 font-medium text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
          >
            今日已更新
          </span>
          <span
            v-if="episodeLabel"
            class="rounded-xs bg-white/80 px-1.5 py-0.5 text-gray-600 dark:bg-zinc-700/70 dark:text-gray-300"
          >
            更至{{ episodeLabel }}
          </span>
          <span
            v-if="item.isFollowed"
            class="rounded-xs bg-amber-50 px-1.5 py-0.5 font-medium text-amber-600 dark:bg-amber-900/30 dark:text-amber-400"
          >
            已追
          </span>
        </div>

        <div
          class="mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-500 dark:text-gray-400"
        >
          <span v-if="ratingLabel" class="inline-flex items-center gap-0.5">
            <Icon name="fluent:star-24-regular" width="12" height="12" />
            {{ ratingLabel }}
          </span>
          <span v-if="item.airTime" class="inline-flex items-center gap-0.5">
            <Icon name="fluent:clock-24-regular" width="12" height="12" />
            {{ item.airTime }}
          </span>
          <span
            v-if="!item.inSite"
            class="inline-flex items-center gap-0.5 text-gray-400 dark:text-gray-500"
          >
            站内未收录
            <Icon
              v-if="bangumiUrl"
              name="fluent:open-24-regular"
              width="11"
              height="11"
            />
          </span>
        </div>
      </div>
    </div>
  </component>
</template>

<script setup>
import {
  buildBangumiUrl,
  formatEpisodeLabel,
  formatRating,
} from "~/utils/airing-schedule";

const props = defineProps({
  item: {
    type: Object,
    required: true,
  },
});

const NuxtLink = resolveComponent("NuxtLink");

const bangumiUrl = computed(() => buildBangumiUrl(props.item.bgmid));

const linkComponent = computed(() => {
  if (props.item.inSite && props.item.animeId) return NuxtLink;
  if (!props.item.inSite && bangumiUrl.value) return "a";
  return "div";
});

const linkProps = computed(() => {
  if (props.item.inSite && props.item.animeId) {
    return {
      to: {
        name: "anime-la",
        params: { la: props.item.animeId },
        query: props.item.latestEpisode
          ? { episode: props.item.latestEpisode }
          : {},
      },
    };
  }
  if (!props.item.inSite && bangumiUrl.value) {
    return {
      href: bangumiUrl.value,
      target: "_blank",
      rel: "noopener noreferrer",
    };
  }
  return {};
});

const episodeLabel = computed(() => formatEpisodeLabel(props.item.latestEpisode));
const ratingLabel = computed(() => formatRating(props.item.ratingScore));
</script>
