<template>
  <div class="flex flex-col gap-3">
    <div class="surface-raised rounded-control p-3 text-xs leading-relaxed dark:bg-zinc-800">
      <div class="flex items-center justify-between gap-2">
        <span class="text-sm font-medium">当前弹幕源</span>
        <NTag size="small" :type="statusTagType" :bordered="false">
          {{ statusLabel }}
        </NTag>
      </div>

      <div v-if="currentPool" class="mt-2 min-w-0">
        <div class="truncate text-sm text-gray-700 dark:text-zinc-200">
          {{ currentPool.animeTitle }}
        </div>
        <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-gray-400">
          <span class="break-all">{{ currentEpisodeLabel }}</span>
          <span>·</span>
          <span>共 {{ danmaku.state.commentCount }} 条弹幕</span>
        </div>
      </div>
      <div v-else class="mt-2 text-gray-400">
        {{ unavailableText }}
      </div>

      <div
        v-if="danmaku.state.status === 'error' && danmaku.state.errorMessage"
        class="mt-2 break-all text-red-500"
      >
        {{ danmaku.state.errorMessage }}
      </div>

      <div class="mt-3">
        <NButton
          secondary
          size="small"
          class="w-full"
          :loading="matching"
          @click="rematch"
        >
          <template #icon>
            <Icon icon="fluent:arrow-sync-24-regular" width="16" height="16" />
          </template>
          重新自动匹配
        </NButton>
      </div>
    </div>

    <div>
      <div class="mb-1.5 flex items-center justify-between gap-2">
        <span class="text-sm font-medium">手动选择弹幕源</span>
        <span class="text-xs text-gray-400">点候选展开剧集，再点集数切换</span>
      </div>

      <div class="flex items-center gap-2">
        <NInput
          v-model:value="keyword"
          size="small"
          clearable
          placeholder="输入番剧名或别名搜索"
          @keyup.enter="search"
        />
        <NButton
          secondary
          size="small"
          :loading="danmaku.poolsLoading"
          @click="search"
        >
          搜索
        </NButton>
      </div>

      <div class="mt-2 max-h-[320px] overflow-y-auto pr-0.5">
        <div
          v-if="danmaku.poolsLoading"
          class="flex items-center justify-center gap-2 py-6 text-xs text-gray-400"
        >
          <NSpin size="small" />
          正在搜索弹幕库…
        </div>

        <div
          v-else-if="danmaku.poolsError"
          class="rounded-control bg-red-50 px-3 py-2 text-xs break-all text-red-500 dark:bg-red-950/30"
        >
          {{ danmaku.poolsError }}
        </div>

        <div
          v-else-if="danmaku.pools.length === 0"
          class="py-6 text-center text-xs text-gray-400"
        >
          没有搜索到候选弹幕源
        </div>

        <div v-else class="flex flex-col gap-2">
          <div
            v-for="pool in danmaku.pools"
            :key="pool.animeId"
            class="surface-card overflow-hidden rounded-control"
          >
            <button
              type="button"
              class="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800"
              :aria-expanded="danmaku.expandedAnimeId === pool.animeId"
              @click="toggleCandidate(pool.animeId)"
            >
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="max-w-full truncate text-sm font-medium">
                    {{ pool.title || pool.animeTitle }}
                  </span>
                  <NTag
                    v-if="pool.source"
                    size="tiny"
                    :bordered="false"
                  >
                    {{ pool.source }}
                  </NTag>
                  <NTag v-if="pool.year" size="tiny" :bordered="false">
                    {{ pool.year }}
                  </NTag>
                  <NTag v-if="pool.episodeCount" size="tiny" :bordered="false">
                    {{ pool.episodeCount }} 集
                  </NTag>
                  <NTag
                    v-if="pool.animeId === danmaku.suggestedAnimeId"
                    size="tiny"
                    type="info"
                    :bordered="false"
                  >
                    推荐
                  </NTag>
                  <NTag
                    v-if="pool.animeId === danmaku.matchedAnimeId || pool.matched"
                    size="tiny"
                    type="success"
                    :bordered="false"
                  >
                    已匹配
                  </NTag>
                </div>
                <div
                  v-if="pool.animeTitle && pool.animeTitle !== pool.title"
                  class="mt-1 truncate text-xs text-gray-400"
                >
                  {{ pool.animeTitle }}
                </div>
              </div>
              <Icon
                :icon="
                  danmaku.expandedAnimeId === pool.animeId
                    ? 'material-symbols:expand-less'
                    : 'material-symbols:expand-more'
                "
                width="18"
                height="18"
                class="mt-0.5 shrink-0 text-gray-400"
              />
            </button>

            <div
              v-if="danmaku.expandedAnimeId === pool.animeId"
              class="border-t border-gray-100 px-3 py-2 dark:border-zinc-800"
            >
              <div
                v-if="danmaku.episodesLoading"
                class="flex items-center gap-2 py-2 text-xs text-gray-400"
              >
                <NSpin size="small" />
                正在加载剧集…
              </div>
              <div
                v-else-if="danmaku.episodesError"
                class="break-all py-1 text-xs text-red-500"
              >
                {{ danmaku.episodesError }}
              </div>
              <div
                v-else-if="danmaku.episodes.length === 0"
                class="py-1 text-xs text-gray-400"
              >
                该弹幕源暂无可选剧集
              </div>
              <div v-else class="flex max-h-[200px] flex-col gap-1 overflow-y-auto">
                <button
                  v-for="episode in danmaku.episodes"
                  :key="episode.episodeId"
                  type="button"
                  class="flex w-full items-center gap-2 rounded-xs px-2 py-1.5 text-left text-xs transition-colors hover:bg-gray-100 dark:hover:bg-zinc-800"
                  :class="
                    episode.episodeId === currentEpisodeId
                      ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400'
                      : ''
                  "
                  @click="selectEpisode(pool, episode)"
                >
                  <span class="min-w-0 flex-1 truncate">
                    {{ formatEpisode(episode) }}
                  </span>
                  <NTag
                    v-if="
                      episode.episodeId === danmaku.matchedEpisodeId &&
                      episode.episodeId !== currentEpisodeId
                    "
                    size="tiny"
                    type="success"
                    :bordered="false"
                  >
                    本集
                  </NTag>
                  <NTag
                    v-if="episode.episodeId === currentEpisodeId"
                    size="tiny"
                    type="info"
                    :bordered="false"
                  >
                    当前
                  </NTag>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import type {
  DanmakuPoolCandidate,
  DanmakuPoolEpisode,
} from "@lavaanime/shared";
import type { DanmakuStore } from "~/composables/danmaku";

const props = defineProps<{
  danmaku: DanmakuStore;
}>();

const emit = defineEmits<{
  close: [];
}>();

const keyword = ref(props.danmaku.poolsKeyword ?? "");

const currentPool = computed(() => props.danmaku.state.pool);
const currentEpisodeId = computed(
  () => props.danmaku.state.pool?.episodeId ?? null,
);
const matching = computed(
  () => props.danmaku.state.status === "matching" || props.danmaku.state.loading,
);

const statusLabel = computed(() => {
  const state = props.danmaku.state;
  if (state.status === "matching" || state.loading) return "匹配中";
  if (state.status === "ready") return "已就绪";
  if (state.status === "unavailable") return "未找到";
  if (state.status === "error") return "加载失败";
  return "待匹配";
});

const statusTagType = computed<"default" | "success" | "warning" | "error" | "info">(() => {
  const state = props.danmaku.state;
  if (state.status === "ready") return "success";
  if (state.status === "matching" || state.loading) return "info";
  if (state.status === "unavailable") return "warning";
  if (state.status === "error") return "error";
  return "default";
});

const currentEpisodeLabel = computed(() => {
  const pool = props.danmaku.state.pool;
  if (!pool) return "";
  if (pool.episodeTitle?.trim()) return pool.episodeTitle.trim();
  if (pool.episodeNumber?.trim()) return `第 ${pool.episodeNumber} 话`;
  return "未知集数";
});

const unavailableText = computed(() => {
  const state = props.danmaku.state;
  switch (state.reason) {
    case "not_configured":
      return "服务端尚未配置弹幕源，请联系管理员在后台配置。";
    case "disabled":
      return "站点已关闭弹幕功能。";
    case "no_bangumi":
      return "该番剧未绑定 Bangumi，未开放弹幕。";
    case "not_matched":
      return "没有自动匹配到弹幕池，可在下方手动搜索选择。";
    case "episode_not_found":
      return "匹配到弹幕池，但其中没有当前集数，可手动换源。";
    case "rate_limited":
      return "弹幕源请求过于频繁，请稍后再试或手动换源。";
    case "upstream_error":
      return state.errorMessage || "弹幕源暂时不可用，请稍后重试。";
    default:
      return state.errorMessage || "尚未匹配到弹幕源。";
  }
});

function formatEpisode(episode: DanmakuPoolEpisode): string {
  const num = episode.episodeNumber?.trim();
  const title = episode.episodeTitle?.trim();
  const numLabel = num ? `第 ${num} 话` : "";
  if (!title) return numLabel || episode.episodeId;
  if (numLabel && title !== num) return `${numLabel} · ${title}`;
  return title;
}

async function search() {
  await props.danmaku.loadPools(keyword.value);
}

async function toggleCandidate(animeId: string) {
  await props.danmaku.loadEpisodes(animeId);
}

function selectEpisode(pool: DanmakuPoolCandidate, episode: DanmakuPoolEpisode) {
  void props.danmaku.selectEpisode(pool, episode);
  emit("close");
}

async function rematch() {
  await props.danmaku.autoMatch();
}

watch(
  () => props.danmaku.poolsKeyword,
  (value) => {
    if (value !== null && value !== undefined) keyword.value = value;
  },
);
</script>
