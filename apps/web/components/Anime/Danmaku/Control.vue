<template>
  <div v-if="visible" class="flex min-w-0 items-center gap-1.5 sm:gap-2">
    <div class="flex shrink-0 items-center gap-1 sm:gap-1.5">
      <NSwitch
        :value="danmaku.enabled"
        size="small"
        aria-label="弹幕开关"
        @update:value="danmaku.enabled = $event"
      />
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="currentColor"
        class="hidden shrink-0 text-gray-500 min-[360px]:block dark:text-zinc-400"
        aria-hidden="true"
      >
        <path
          d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm3 5v2h10V9H7zm0 4v2h7v-2H7z"
        />
      </svg>
      <span class="hidden text-sm text-gray-600 sm:inline dark:text-zinc-300">
        弹幕
      </span>
      <span
        class="inline-flex h-4 shrink-0 items-center rounded-xs bg-blue-50 px-1.5 text-[10px] font-medium leading-none text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
        title="弹幕功能目前处于 Beta 测试阶段"
      >
        Beta
      </span>
    </div>

    <button
      type="button"
      class="surface-control flex min-w-0 flex-1 items-center gap-1.5 rounded-xs px-2 py-1.5 text-left sm:gap-2 sm:px-2.5"
      :title="summary"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="open = true"
    >
      <span
        class="hidden h-2 w-2 shrink-0 rounded-pill min-[360px]:block"
        :class="statusDotClass"
      ></span>
      <span
        v-if="readySummary"
        class="flex min-w-0 flex-1 items-center gap-0.5 whitespace-nowrap text-sm"
      >
        <span class="shrink-0 tabular-nums">{{ readySummary.countText }} 条</span>
        <template v-if="readySummary.channel">
          <span class="hidden shrink-0 text-gray-400 sm:inline" aria-hidden="true">·</span>
          <span class="hidden min-w-0 flex-1 truncate text-gray-500 sm:inline dark:text-zinc-400">
            {{ readySummary.channel }}
          </span>
        </template>
        <template v-if="readySummary.episode">
          <span class="shrink-0 text-gray-400" aria-hidden="true">·</span>
          <span class="shrink-0">{{ readySummary.episode }}</span>
        </template>
      </span>
      <span v-else class="min-w-0 flex-1 truncate text-sm">{{ summary }}</span>
      <Icon
        icon="material-symbols:expand-more"
        class="h-4 w-4 shrink-0 text-gray-400"
      />
    </button>

    <NButton
      secondary
      circle
      size="small"
      aria-label="弹幕设置"
      title="弹幕设置"
      @click="settingsOpen = true"
    >
      <template #icon>
        <Icon
          icon="fluent:options-24-regular"
          width="18"
          height="18"
          class="text-[#6b7280]"
        />
      </template>
    </NButton>

    <!-- 弹幕设置：手机端底部抽屉 / 桌面端 UniModal，全部参数自动保存并实时生效 -->
    <UniModal
      v-if="!isMobile"
      v-model:show="settingsOpen"
      title="弹幕设置"
      :max-width="480"
    >
      <template #header>
        <div class="flex min-w-0 items-center gap-1.5">
          <h3 class="truncate text-base font-semibold">弹幕设置</h3>
          <span
            class="inline-flex h-4 shrink-0 items-center rounded-xs bg-blue-50 px-1.5 text-[10px] font-medium leading-none text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
            title="弹幕功能目前处于 Beta 测试阶段"
          >
            Beta
          </span>
        </div>
        <p class="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
          调整密度、透明度与显示效果，自动保存并实时生效
        </p>
      </template>
      <div class="max-h-[min(68vh,620px)] overflow-y-auto px-0.5 pb-1">
        <AnimeDanmakuSettingsPanel :danmaku="danmaku" />
      </div>
    </UniModal>

    <NDrawer
      v-else
      v-model:show="settingsOpen"
      placement="bottom"
      height="min(84dvh, 680px)"
      class="lava-danmaku-settings-drawer"
    >
      <NDrawerContent
        :closable="false"
        body-content-style="padding: 0; overflow: hidden;"
      >
        <div class="flex h-full min-h-0 w-full flex-col bg-white dark:bg-[#18181c]">
          <header class="flex shrink-0 items-start gap-3 px-4 pt-4">
            <div class="min-w-0 flex-1">
              <div class="flex min-w-0 items-center gap-1.5">
                <h2 class="truncate text-base font-semibold text-gray-800 dark:text-zinc-100">
                  弹幕设置
                </h2>
                <span
                  class="inline-flex h-4 shrink-0 items-center rounded-xs bg-blue-50 px-1.5 text-[10px] font-medium leading-none text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
                  title="弹幕功能目前处于 Beta 测试阶段"
                >
                  Beta
                </span>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-gray-500 dark:text-zinc-400">
                调整密度、透明度与显示效果，自动保存并实时生效
              </p>
            </div>
            <button
              type="button"
              class="grid h-8 w-8 shrink-0 place-items-center rounded-pill text-gray-500 transition hover:bg-black/5 active:scale-90 dark:text-gray-400 dark:hover:bg-white/10"
              aria-label="关闭"
              @click="settingsOpen = false"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  d="M18.3 5.71a1 1 0 0 0-1.41 0L12 10.59 7.11 5.7A1 1 0 0 0 5.7 7.11L10.59 12 5.7 16.89a1 1 0 1 0 1.41 1.41L12 13.41l4.89 4.89a1 1 0 0 0 1.41-1.41L13.41 12l4.89-4.89a1 1 0 0 0 0-1.4z"
                />
              </svg>
            </button>
          </header>
          <div class="mt-3 min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <AnimeDanmakuSettingsPanel :danmaku="danmaku" />
          </div>
        </div>
      </NDrawerContent>
    </NDrawer>

    <!-- 桌面端：站点统一居中弹框，内容区独立滚动，不会向上/下溢出屏幕 -->
    <UniModal
      v-if="!isMobile"
      v-model:show="open"
      title="选择弹幕源"
      :max-width="520"
    >
      <template #header>
        <div class="flex min-w-0 items-center gap-1.5">
          <h3 class="truncate text-base font-semibold">选择弹幕源</h3>
          <span
            class="inline-flex h-4 shrink-0 items-center rounded-xs bg-blue-50 px-1.5 text-[10px] font-medium leading-none text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
            title="弹幕功能目前处于 Beta 测试阶段"
          >
            Beta
          </span>
        </div>
        <p class="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
          {{ SOURCE_HELP_TEXT }}
        </p>
      </template>
      <div class="flex min-h-0 max-h-[min(68vh,560px)] flex-col">
        <AnimeDanmakuSourcePanel :danmaku="danmaku" @close="open = false" />
      </div>
    </UniModal>

    <!-- 手机端：底部抽屉，16px 呼吸感内边距与固定头部/滚动列表 -->
    <NDrawer
      v-else
      v-model:show="open"
      placement="bottom"
      height="min(82dvh, 660px)"
      class="lava-danmaku-source-drawer"
    >
      <NDrawerContent
        :closable="false"
        body-content-style="padding: 0; overflow: hidden;"
      >
        <div class="flex h-full min-h-0 w-full flex-col bg-white dark:bg-[#18181c]">
          <header class="flex shrink-0 items-start gap-3 px-4 pt-4">
            <div class="min-w-0 flex-1">
              <div class="flex min-w-0 items-center gap-1.5">
                <h2 class="truncate text-base font-semibold text-gray-800 dark:text-zinc-100">
                  选择弹幕源
                </h2>
                <span
                  class="inline-flex h-4 shrink-0 items-center rounded-xs bg-blue-50 px-1.5 text-[10px] font-medium leading-none text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
                  title="弹幕功能目前处于 Beta 测试阶段"
                >
                  Beta
                </span>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-gray-500 dark:text-zinc-400">
                {{ SOURCE_HELP_TEXT }}
              </p>
            </div>
            <button
              type="button"
              class="grid h-8 w-8 shrink-0 place-items-center rounded-pill text-gray-500 transition hover:bg-black/5 active:scale-90 dark:text-gray-400 dark:hover:bg-white/10"
              aria-label="关闭"
              @click="open = false"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  d="M18.3 5.71a1 1 0 0 0-1.41 0L12 10.59 7.11 5.7A1 1 0 0 0 5.7 7.11L10.59 12 5.7 16.89a1 1 0 1 0 1.41 1.41L12 13.41l4.89 4.89a1 1 0 0 0 1.41-1.41L13.41 12l4.89-4.89a1 1 0 0 0 0-1.4z"
                />
              </svg>
            </button>
          </header>
          <div class="mt-3 flex min-h-0 flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <AnimeDanmakuSourcePanel :danmaku="danmaku" @close="open = false" />
          </div>
        </div>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<script setup lang="ts">
import { getDanmakuSourceLabel } from "@lavaanime/shared";
import { Icon } from "@iconify/vue";
import { breakpointsTailwind, useBreakpoints } from "@vueuse/core";
import { useCloseWatcher } from "~/composables/useCloseWatcher";
import type { AnimeStore } from "~/composables/anime";
import type { DanmakuStore } from "~/composables/danmaku";

const props = defineProps<{
  anime: AnimeStore;
  danmaku: DanmakuStore;
}>();

const SOURCE_HELP_TEXT =
  "弹幕功能目前处于 Beta 测试阶段，自动匹配不准时可手动切换渠道或剧集，仅换弹幕，不影响视频播放。";

const breakpoints = useBreakpoints(breakpointsTailwind);
const isMobile = breakpoints.smaller("sm");
const open = ref(false);
const settingsOpen = ref(false);

useCloseWatcher(
  () => open.value,
  () => {
    open.value = false;
  },
  () => isMobile.value,
);

useCloseWatcher(
  () => settingsOpen.value,
  () => {
    settingsOpen.value = false;
  },
  () => true,
);

// 保守策略：仅绑定了 Bangumi 的番剧、且服务端已配置并开启弹幕时展示控件
const visible = computed(
  () =>
    props.anime.bgmID != null &&
    props.danmaku.state.configured &&
    props.danmaku.state.enabled !== false,
);

function formatEpisodeLabel(raw: string | null | undefined): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return "";
  const normalized = /^0+\d/.test(text) ? text.replace(/^0+(?=\d)/, "") : text;
  return `第${normalized}话`;
}

const numberFormatter = new Intl.NumberFormat("zh-CN");

const readySummary = computed(() => {
  const state = props.danmaku.state;
  if (state.status !== "ready" || !state.pool) return null;
  const channel = getDanmakuSourceLabel(state.pool.source);
  const episode = formatEpisodeLabel(state.pool.episodeNumber);
  const count = Math.max(
    0,
    props.danmaku.displayedCount ?? state.commentCount,
  );
  return {
    channel,
    episode,
    countText: numberFormatter.format(count),
  };
});

const summary = computed(() => {
  const state = props.danmaku.state;
  if (state.status === "matching" || state.loading) return "弹幕匹配中…";
  const ready = readySummary.value;
  if (ready) {
    const meta = [ready.channel, ready.episode].filter(Boolean).join(" ");
    return meta
      ? `弹幕 · ${ready.countText} 条 · ${meta}`
      : `弹幕 · ${ready.countText} 条`;
  }
  if (state.status === "error") return "弹幕加载失败";
  if (state.status === "unavailable") {
    switch (state.reason) {
      case "not_configured":
        return "弹幕源未配置";
      case "disabled":
        return "弹幕功能已关闭";
      case "no_bangumi":
        return "该番剧未开放弹幕";
      case "not_matched":
        return "未匹配到弹幕源";
      case "episode_not_found":
        return "未找到对应集数弹幕";
      case "rate_limited":
        return "弹幕源请求过于频繁";
      case "upstream_error":
        return "弹幕源暂时不可用";
      default:
        return "未匹配到弹幕源";
    }
  }
  return "弹幕待匹配";
});

const statusDotClass = computed(() => {
  const state = props.danmaku.state;
  if (state.status === "matching" || state.loading) {
    return "animate-pulse bg-amber-500";
  }
  if (state.status === "ready") return "bg-emerald-500";
  if (state.status === "error") return "bg-red-500";
  if (state.status === "unavailable") return "bg-amber-500";
  return "bg-gray-300 dark:bg-zinc-600";
});

watch(open, (value) => {
  if (value) {
    void props.danmaku.loadPools(props.danmaku.poolsKeyword ?? undefined);
  }
});
</script>
