<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3">
    <!-- 当前弹幕源：固定在上方，不随候选列表滚动 -->
    <section class="shrink-0 rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-1.5">
          <span class="text-sm font-medium text-gray-800 dark:text-zinc-100">当前弹幕源</span>
          <span
            class="inline-flex h-5 shrink-0 items-center rounded-pill px-2 text-[11px] font-medium"
            :class="statusPillClass"
          >
            {{ statusLabel }}
          </span>
        </div>
        <NButton
          secondary
          size="small"
          :loading="matching"
          @click="rematch"
        >
          <template #icon>
            <Icon icon="fluent:arrow-sync-24-regular" width="15" height="15" />
          </template>
          重新匹配
        </NButton>
      </div>

      <div v-if="currentPool" class="mt-2 min-w-0">
        <div class="truncate text-sm font-medium text-gray-800 dark:text-zinc-100">
          {{ currentTitle }}
        </div>
        <div
          class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-gray-500 dark:text-zinc-400"
        >
          <span
            v-if="currentSourceLabel"
            class="inline-flex h-5 items-center rounded-xs bg-white/85 px-1.5 text-[11px] font-medium text-gray-600 dark:bg-zinc-700/80 dark:text-zinc-200"
          >
            {{ currentSourceLabel }}
          </span>
          <span v-if="currentSourceLabel && currentEpisodeLabel" aria-hidden="true">·</span>
          <span v-if="currentEpisodeLabel">{{ currentEpisodeLabel }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ danmaku.state.commentCount }} 条弹幕</span>
        </div>
      </div>
      <div v-else class="mt-2 text-xs leading-relaxed text-gray-500 dark:text-zinc-400">
        {{ unavailableText }}
      </div>

      <div
        v-if="danmaku.state.status === 'error' && danmaku.state.errorMessage"
        class="mt-2 break-words text-xs leading-relaxed text-red-500"
      >
        {{ danmaku.state.errorMessage }}
      </div>
    </section>

    <!-- 搜索区：固定在候选列表上方 -->
    <div class="shrink-0 space-y-2">
      <div class="flex items-center gap-2">
        <NInput
          v-model:value="keyword"
          size="small"
          clearable
          placeholder="输入番剧名或别名搜索"
          class="min-w-0 flex-1"
          @keyup.enter="search"
        >
          <template #prefix>
            <Icon
              icon="material-symbols:search-rounded"
              width="16"
              height="16"
              class="text-gray-400"
            />
          </template>
        </NInput>
        <NButton
          secondary
          size="small"
          :loading="danmaku.poolsLoading"
          @click="search"
        >
          搜索
        </NButton>
      </div>
      <div class="flex items-center justify-between gap-2 px-0.5 text-xs text-gray-400 dark:text-zinc-500">
        <span>候选弹幕源</span>
        <span v-if="!danmaku.poolsLoading && danmaku.pools.length">
          {{ danmaku.pools.length }} 个结果 · 点击展开剧集
        </span>
        <span v-else>点击展开剧集切换</span>
      </div>
    </div>

    <!-- 候选列表：独立顺滑滚动 -->
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
      <div
        v-if="danmaku.poolsLoading"
        class="flex items-center justify-center gap-2 rounded-card bg-[#F4F5F7] py-8 text-xs text-gray-500 dark:bg-zinc-800/70 dark:text-zinc-400"
      >
        <NSpin size="small" />
        正在搜索弹幕库…
      </div>

      <div
        v-else-if="danmaku.poolsError"
        class="rounded-card bg-red-50 px-3.5 py-3 text-xs leading-relaxed break-words text-red-500 dark:bg-red-950/30"
      >
        {{ danmaku.poolsError }}
      </div>

      <div
        v-else-if="danmaku.pools.length === 0"
        class="rounded-card bg-[#F4F5F7] px-4 py-8 text-center text-xs text-gray-500 dark:bg-zinc-800/70 dark:text-zinc-400"
      >
        没有搜索到候选弹幕源，可换个关键词试试
      </div>

      <div v-else class="flex flex-col gap-2">
        <div
          v-for="pool in danmaku.pools"
          :key="pool.animeId"
          class="rounded-card bg-[#F4F5F7] transition-colors dark:bg-zinc-800/80"
          :class="
            danmaku.expandedAnimeId === pool.animeId
              ? 'bg-[#EEF0F3] dark:bg-zinc-800'
              : ''
          "
        >
          <button
            type="button"
            class="flex w-full items-center gap-2.5 rounded-card px-3.5 py-3 text-left"
            :aria-expanded="danmaku.expandedAnimeId === pool.animeId"
            @click="toggleCandidate(pool.animeId)"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm font-medium text-gray-800 dark:text-zinc-100">
                {{ displayTitle(pool) }}
              </div>
              <div
                class="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-gray-500 dark:text-zinc-400"
              >
                <span
                  class="inline-flex h-5 items-center rounded-xs bg-white/85 px-1.5 text-[11px] font-medium text-gray-600 dark:bg-zinc-700/80 dark:text-zinc-200"
                >
                  {{ getDanmakuSourceLabel(pool.source) || "其他平台" }}
                </span>
                <template v-if="pool.year">
                  <span aria-hidden="true">·</span>
                  <span>{{ pool.year }}</span>
                </template>
                <template v-if="pool.episodeCount">
                  <span aria-hidden="true">·</span>
                  <span>{{ pool.episodeCount }} 集</span>
                </template>
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-1.5">
              <span
                v-if="isCurrentPool(pool)"
                class="inline-flex h-5 items-center rounded-pill bg-emerald-50 px-2 text-[11px] font-medium text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
              >
                当前
              </span>
              <span
                v-else-if="isSuggestedPool(pool)"
                class="inline-flex h-5 items-center rounded-pill bg-blue-50 px-2 text-[11px] font-medium text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
              >
                推荐
              </span>
              <Icon
                :icon="
                  danmaku.expandedAnimeId === pool.animeId
                    ? 'material-symbols:expand-less'
                    : 'material-symbols:expand-more'
                "
                width="18"
                height="18"
                class="text-gray-400"
              />
            </div>
          </button>

          <div
            v-if="danmaku.expandedAnimeId === pool.animeId"
            class="px-3.5 pb-3.5"
          >
            <div class="rounded-control bg-white/80 p-2.5 dark:bg-zinc-900/50">
              <div
                v-if="danmaku.episodesLoading"
                class="flex items-center justify-center gap-2 py-3 text-xs text-gray-400"
              >
                <NSpin size="small" />
                正在加载剧集…
              </div>
              <div
                v-else-if="danmaku.episodesError"
                class="break-words py-1 text-xs leading-relaxed text-red-500"
              >
                {{ danmaku.episodesError }}
              </div>
              <div
                v-else-if="danmaku.episodes.length === 0"
                class="py-2 text-center text-xs text-gray-400"
              >
                该弹幕源暂无可选剧集
              </div>
              <div
                v-else
                class="grid grid-cols-5 gap-1.5 sm:grid-cols-6"
              >
                <button
                  v-for="episode in danmaku.episodes"
                  :key="episode.episodeId"
                  type="button"
                  class="flex h-9 min-w-0 items-center justify-center rounded-control px-1.5 text-xs font-medium transition-colors"
                  :class="
                    episode.episodeId === currentEpisodeId
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#F4F5F7] text-gray-700 hover:bg-[#E8EAEE] active:bg-[#DFE2E7] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700'
                  "
                  :title="formatEpisodeTitle(episode, pool)"
                  :aria-pressed="episode.episodeId === currentEpisodeId"
                  @click="selectEpisode(pool, episode)"
                >
                  <span class="truncate">{{ formatEpisodeShort(episode, pool) }}</span>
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
import {
  getDanmakuSourceLabel,
} from "@lavaanime/shared";
import type {
  DanmakuPoolCandidate,
  DanmakuPoolEpisode,
  DanmakuPoolRef,
} from "@lavaanime/shared";
import { Icon } from "@iconify/vue";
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

const statusPillClass = computed(() => {
  const state = props.danmaku.state;
  if (state.status === "ready") {
    return "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400";
  }
  if (state.status === "matching" || state.loading) {
    return "bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400";
  }
  if (state.status === "unavailable") {
    return "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400";
  }
  if (state.status === "error") {
    return "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400";
  }
  return "bg-white/85 text-gray-500 dark:bg-zinc-700/80 dark:text-zinc-300";
});

function stripTitleSuffix(raw: string | null | undefined): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  return (
    text
      .replace(/\s*[（(](?:\d{4}|N\/A)[)）]\s*【[^】]*】\s*from\s+\S+\s*$/i, "")
      .replace(/\s*from\s+[A-Za-z0-9_.-]+\s*$/i, "")
      .trim() || text
  );
}

function cleanEpisodeTitle(
  raw: string | null | undefined,
  animeTitle?: string,
): string {
  let text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  text = text
    .replace(/^\s*【\s*[A-Za-z0-9_.-]{1,20}\s*】\s*/i, "")
    .replace(/\s*from\s+[A-Za-z0-9_.-]+\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const title = stripTitleSuffix(animeTitle);
  if (title) {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text
      .replace(new RegExp(`《\\s*${escaped}\\s*》`, "gi"), "")
      .replace(new RegExp(escaped, "gi"), "")
      .replace(/^[\s·:：\-—]+|[\s·:：\-—]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  return text;
}

function formatEpisodeNumber(raw: string | null | undefined): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  return /^0+\d/.test(text) ? text.replace(/^0+(?=\d)/, "") : text;
}

function inferSourceLabel(pool: DanmakuPoolRef | null | undefined): string {
  if (!pool) return "";
  const direct = getDanmakuSourceLabel(pool.source);
  if (direct) return direct;
  const fromTitle = /from\s+([A-Za-z0-9_.-]+)\s*$/i.exec(pool.animeTitle ?? "");
  if (fromTitle) return getDanmakuSourceLabel(fromTitle[1]);
  const fromEpisode = /【\s*([A-Za-z0-9_.-]{1,20})\s*】/.exec(pool.episodeTitle ?? "");
  if (fromEpisode) return getDanmakuSourceLabel(fromEpisode[1]);
  return "";
}

const currentTitle = computed(
  () => stripTitleSuffix(currentPool.value?.animeTitle) || "当前弹幕源",
);

const currentSourceLabel = computed(() => inferSourceLabel(currentPool.value));

const currentEpisodeLabel = computed(() => {
  const pool = currentPool.value;
  if (!pool) return "";
  const num = formatEpisodeNumber(pool.episodeNumber);
  if (num) return `第${num}话`;
  const cleaned = cleanEpisodeTitle(pool.episodeTitle, pool.animeTitle);
  const extracted = /(?:第\s*)?(\d+(?:\.\d+)?)\s*(?:[话集回])/.exec(cleaned);
  if (extracted) return `第${formatEpisodeNumber(extracted[1])}话`;
  return cleaned.slice(0, 16) || "当前集";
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

function displayTitle(pool: DanmakuPoolCandidate): string {
  return stripTitleSuffix(pool.title) || stripTitleSuffix(pool.animeTitle) || "未命名番剧";
}

function isCurrentPool(pool: DanmakuPoolCandidate): boolean {
  const currentAnimeId = currentPool.value?.animeId;
  if (currentAnimeId) return currentAnimeId === pool.animeId;
  return pool.animeId === props.danmaku.matchedAnimeId || pool.matched;
}

function isSuggestedPool(pool: DanmakuPoolCandidate): boolean {
  return (
    pool.animeId === props.danmaku.suggestedAnimeId && !isCurrentPool(pool)
  );
}

function formatEpisodeTitle(
  episode: DanmakuPoolEpisode,
  pool: DanmakuPoolCandidate,
): string {
  const num = formatEpisodeNumber(episode.episodeNumber);
  const cleaned = cleanEpisodeTitle(episode.episodeTitle, pool.title || pool.animeTitle);
  if (num && cleaned) return `第${num}话 · ${cleaned}`;
  if (num) return `第${num}话`;
  return cleaned || "当前集";
}

function formatEpisodeShort(
  episode: DanmakuPoolEpisode,
  pool: DanmakuPoolCandidate,
): string {
  const num = formatEpisodeNumber(episode.episodeNumber);
  if (num) return `第${num}话`;
  const cleaned = cleanEpisodeTitle(episode.episodeTitle, pool.title || pool.animeTitle);
  const extracted = /(?:第\s*)?(\d+(?:\.\d+)?)\s*(?:[话集回])/.exec(cleaned);
  if (extracted) return `第${formatEpisodeNumber(extracted[1])}话`;
  return cleaned.slice(0, 6) || "正片";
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
