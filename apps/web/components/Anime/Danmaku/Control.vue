<template>
  <div v-if="visible" class="flex min-w-0 items-center gap-2">
    <div class="flex shrink-0 items-center gap-1.5">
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
        class="text-gray-500 dark:text-zinc-400"
        aria-hidden="true"
      >
        <path
          d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm3 5v2h10V9H7zm0 4v2h7v-2H7z"
        />
      </svg>
      <span class="hidden text-sm text-gray-600 sm:inline dark:text-zinc-300">
        弹幕
      </span>
    </div>

    <NPopover
      v-if="!isMobile"
      v-model:show="open"
      trigger="click"
      placement="top-start"
      :show-arrow="false"
      :style="{ padding: 0 }"
    >
      <template #trigger>
        <button
          type="button"
          class="surface-control flex min-w-0 flex-1 items-center gap-2 rounded-xs px-2.5 py-1.5 text-left"
          aria-haspopup="dialog"
          :aria-expanded="open"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-pill"
            :class="statusDotClass"
          ></span>
          <span class="min-w-0 flex-1 truncate text-sm">{{ summary }}</span>
          <Icon
            name="material-symbols:expand-more"
            class="h-4 w-4 shrink-0 text-gray-400"
          />
        </button>
      </template>
      <div class="w-[380px] max-w-[calc(100vw-24px)]">
        <AnimeDanmakuSourcePanel :danmaku="danmaku" @close="open = false" />
      </div>
    </NPopover>

    <button
      v-else
      type="button"
      class="surface-control flex min-w-0 flex-1 items-center gap-2 rounded-xs px-2.5 py-1.5 text-left"
      aria-haspopup="dialog"
      @click="open = true"
    >
      <span
        class="h-2 w-2 shrink-0 rounded-pill"
        :class="statusDotClass"
      ></span>
      <span class="min-w-0 flex-1 truncate text-sm">{{ summary }}</span>
      <Icon
        name="material-symbols:expand-more"
        class="h-4 w-4 shrink-0 text-gray-400"
      />
    </button>

    <NPopover
      trigger="click"
      placement="top"
      :show-arrow="false"
      :style="{ padding: 0 }"
    >
      <template #trigger>
        <button
          type="button"
          class="glass-circle-btn grid h-8 w-8 shrink-0 place-items-center rounded-pill"
          aria-label="弹幕帮助"
        >
          <Icon
            name="material-symbols:help-outline"
            width="18"
            height="18"
          />
        </button>
      </template>
      <div
        class="w-[300px] max-w-[calc(100vw-24px)] space-y-2 p-3 text-xs leading-relaxed text-gray-600 dark:text-zinc-300"
      >
        <p class="font-medium text-gray-800 dark:text-zinc-100">关于站内弹幕</p>
        <p>
          弹幕由弹弹play 或站长自建的 danmu_api 提供，仅对已绑定 Bangumi
          的番剧开放。左侧开关控制弹幕显示/隐藏，并会记住你的偏好。
        </p>
        <p>
          点击状态按钮可重新自动匹配，或手动搜索番剧并选择剧集切换弹幕源（只替换弹幕，不切换视频）。
        </p>
        <p>
          字号、透明度、速度、显示区域、屏蔽类型、防重叠与同步倍速，请使用播放器底栏的弹幕设置按钮调整。
        </p>
      </div>
    </NPopover>

    <NDrawer
      v-if="isMobile"
      v-model:show="open"
      placement="bottom"
      :default-height="600"
      resizable
    >
      <NDrawerContent title="弹幕源" closable body-content-style="padding: 0">
        <div
          class="max-h-[70vh] overflow-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <AnimeDanmakuSourcePanel :danmaku="danmaku" @close="open = false" />
        </div>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import { breakpointsTailwind, useBreakpoints } from "@vueuse/core";
import { useCloseWatcher } from "~/composables/useCloseWatcher";
import type { AnimeStore } from "~/composables/anime";
import type { DanmakuStore } from "~/composables/danmaku";

const props = defineProps<{
  anime: AnimeStore;
  danmaku: DanmakuStore;
}>();

const breakpoints = useBreakpoints(breakpointsTailwind);
const isMobile = breakpoints.smaller("sm");
const open = ref(false);

useCloseWatcher(
  () => open.value,
  () => {
    open.value = false;
  },
  () => isMobile.value,
);

// 保守策略：仅绑定了 Bangumi 的番剧、且服务端已配置并开启弹幕时展示控件
const visible = computed(
  () =>
    props.anime.bgmID != null &&
    props.danmaku.state.configured &&
    props.danmaku.state.enabled !== false,
);

const summary = computed(() => {
  const state = props.danmaku.state;
  if (state.status === "matching" || state.loading) return "弹幕匹配中…";
  if (state.status === "ready" && state.pool) {
    const episode =
      state.pool.episodeTitle?.trim() || `第 ${state.pool.episodeNumber} 话`;
    return `弹幕 · ${state.commentCount} 条 · ${episode}`;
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
