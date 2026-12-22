<template>
  <section
    v-if="visible && poll"
    class="relative isolate h-[128px] w-full max-w-[380px] overflow-hidden rounded-card bg-[#F3F5F7] text-gray-900 dark:bg-zinc-900 dark:text-zinc-100 sm:h-[136px] sm:max-w-[400px]"
  >
    <!-- 20° 旋转的三行动态海报墙，行方向交替、缓慢漂移 -->
    <div
      class="poster-wall pointer-events-none absolute opacity-45 dark:opacity-50"
      aria-hidden="true"
    >
      <div
        v-for="row in posterRows"
        :key="row.key"
        class="poster-row"
        :class="row.reverse ? 'poster-row-reverse' : ''"
        :style="{ animationDuration: row.duration }"
      >
        <div
          v-for="tile in row.tiles"
          :key="tile.key"
          class="poster-tile"
        >
          <div class="poster-card">
            <img
              :src="tile.url"
              width="60"
              height="90"
              alt=""
              loading="eager"
              decoding="async"
              class="block h-full w-full object-cover transition-opacity duration-300"
              :class="loadedPosterUrls.has(tile.url) ? 'opacity-100' : 'opacity-0'"
              @load="markPosterLoaded(tile.url)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- 渐变遮罩：左侧 56% 干净留白托底文字，右侧轻透出海报墙 -->
    <div class="wall-mask-light pointer-events-none absolute inset-0 dark:hidden" aria-hidden="true"></div>
    <div class="wall-mask-dark pointer-events-none absolute inset-0 hidden dark:block" aria-hidden="true"></div>

    <button
      v-if="dismissible"
      type="button"
      aria-label="关闭投票提醒"
      class="absolute right-2.5 top-2.5 z-20 hidden h-6 w-6 items-center justify-center rounded-pill bg-white/80 text-gray-500 shadow-sm backdrop-blur transition-colors hover:bg-white hover:text-gray-800 active:scale-95 dark:bg-zinc-800/90 dark:text-gray-300 dark:hover:bg-zinc-700 dark:hover:text-white md:inline-flex"
      @click.stop.prevent="dismiss"
    >
      <svg viewBox="0 0 20 20" fill="currentColor" class="h-3 w-3" aria-hidden="true">
        <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
      </svg>
    </button>

    <div class="relative z-10 flex h-full flex-col px-4 py-3.5 sm:px-5 sm:py-4">
      <div class="flex items-center gap-1.5 text-[11px] font-medium text-gray-600 dark:text-gray-300">
        <span
          class="inline-block h-1.5 w-1.5 shrink-0 rounded-pill"
          :class="[statusDotClass, phase === 'open' ? 'animate-pulse' : '']"
        ></span>
        <span class="truncate">{{ statusLabel }}</span>
      </div>

      <h2
        class="mt-2 line-clamp-1 text-[15px] font-semibold leading-snug tracking-tight text-gray-900 dark:text-zinc-50 sm:text-base"
      >
        {{ poll.title }}
      </h2>

      <div class="mt-auto flex items-center justify-between gap-3">
        <p
          class="min-w-0 truncate text-[11px] leading-tight sm:text-xs"
          :class="metaClass"
        >
          {{ metaLabel }}
        </p>

        <NuxtLink
          :to="`/vote/${poll.id}`"
          class="group inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-control bg-blue-600 px-3 text-[11px] font-medium text-white shadow-sm transition-colors hover:bg-blue-700 active:scale-95 sm:h-8 sm:px-3.5 sm:text-xs"
          @click="handleCtaClick"
        >
          <span>{{ ctaLabel }}</span>
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            class="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5"
          >
            <path
              fill-rule="evenodd"
              d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
              clip-rule="evenodd"
            />
          </svg>
        </NuxtLink>
      </div>
    </div>
  </section>
</template>

<script lang="ts" setup>
import type { VoteActivePoll } from "@lavaanime/shared";
import {
  formatVoteRemaining,
  resolveVotePhase,
  shouldShowVoteOnHome,
} from "@lavaanime/shared";
import { dismissHomeVote, isHomeVoteDismissed } from "~/utils/vote-home";
import { buildVoteBannerMetaLabel } from "~/utils/vote-page";

const props = withDefaults(
  defineProps<{
    variant?: "hero" | "compact";
    placement?: "home" | "index";
    dismissible?: boolean;
    pollOverride?: VoteActivePoll | null;
    preview?: boolean;
  }>(),
  {
    variant: "hero",
    placement: "index",
    dismissible: false,
    pollOverride: null,
    preview: false,
  }
);

const poll = ref<VoteActivePoll | null>(props.pollOverride);
const loaded = ref(Boolean(props.pollOverride));
const dismissed = ref(false);
const now = ref(Date.now());
const loadedPosterUrls = ref<Set<string>>(new Set());

let clockTimer: ReturnType<typeof setInterval> | null = null;

const phase = computed(() => {
  const current = poll.value;
  if (!current) return "upcoming";
  return resolveVotePhase(
    {
      status: current.phase === "closed" ? "closed" : "open",
      startTime: current.startTime,
      endTime: current.endTime,
    },
    now.value
  );
});

const visible = computed(() => {
  if (props.pollOverride) return true;
  if (!loaded.value || !poll.value || dismissed.value) return false;
  if (props.placement === "home") {
    return shouldShowVoteOnHome(poll.value, now.value);
  }
  return poll.value.showOnIndex;
});

const shortCountdownLabel = computed(() => {
  if (!poll.value) return "";
  if (phase.value === "open") {
    return formatVoteRemaining(poll.value.endTime, now.value);
  }
  if (phase.value === "upcoming") {
    const remaining = formatVoteRemaining(poll.value.startTime, now.value);
    return `${remaining.replace(/^剩\s*/, "")}后开始`;
  }
  return "已截止";
});

const statusLabel = computed(() => {
  if (phase.value === "open") return `投票进行中 · ${shortCountdownLabel.value}`;
  if (phase.value === "upcoming") return `即将开始 · ${shortCountdownLabel.value}`;
  return "投票已截止";
});

const statusDotClass = computed(() => {
  if (phase.value === "open") return "bg-emerald-500";
  if (phase.value === "upcoming") return "bg-amber-500";
  return "bg-zinc-400 dark:bg-zinc-500";
});

const hasVoted = computed(
  () => phase.value === "open" && (poll.value?.userVotedCount ?? 0) > 0
);

const metaLabel = computed(() => {
  const current = poll.value;
  if (!current) return "";
  return buildVoteBannerMetaLabel({
    phase: phase.value,
    userVotedCount: current.userVotedCount,
    optionCount: current.optionCount,
    maxVotes: current.maxVotes,
  });
});

const metaClass = computed(() =>
  hasVoted.value
    ? "font-medium text-blue-700 dark:text-blue-300"
    : "text-gray-500 dark:text-gray-400"
);

const ctaLabel = computed(() => {
  if (phase.value === "open") return hasVoted.value ? "修改投票" : "去投票";
  if (phase.value === "upcoming") return "查看详情";
  return "查看排行";
});

const posterRows = computed(() => {
  const posters = [...new Set(poll.value?.posters ?? [])]
    .filter(Boolean)
    .slice(0, 12);
  if (posters.length === 0) return [];
  const rowCount = 3;
  const groups: string[][] = Array.from({ length: rowCount }, () => []);
  posters.forEach((url, index) => {
    groups[index % rowCount].push(url);
  });
  const durations = ["64s", "78s", "70s"];
  return groups
    .filter((group) => group.length > 0)
    .map((group, rowIndex) => {
      const repeatCount = Math.max(
        4,
        Math.ceil(12 / group.length / 4) * 4
      );
      const tiles: Array<{ key: string; url: string }> = [];
      for (let repeat = 0; repeat < repeatCount; repeat += 1) {
        for (let index = 0; index < group.length; index += 1) {
          tiles.push({
            key: `${rowIndex}-${repeat}-${index}`,
            url: group[index],
          });
        }
      }
      return {
        key: rowIndex,
        reverse: rowIndex % 2 === 1,
        duration: durations[rowIndex % durations.length],
        tiles,
      };
    });
});

function markPosterLoaded(url: string) {
  if (loadedPosterUrls.value.has(url)) return;
  const next = new Set(loadedPosterUrls.value);
  next.add(url);
  loadedPosterUrls.value = next;
}

function handleCtaClick(event: MouseEvent) {
  if (props.preview) event.preventDefault();
}

function dismiss() {
  const current = poll.value;
  if (!current || typeof window === "undefined") return;
  dismissed.value = true;
  try {
    dismissHomeVote(window.sessionStorage, current.id);
  } catch {
    // Keep the in-memory dismissal if sessionStorage is unavailable.
  }
}

watch(
  () => props.pollOverride,
  (value) => {
    if (!value) return;
    poll.value = value;
    loaded.value = true;
  },
  { immediate: true }
);

watch(
  () => poll.value?.id,
  () => {
    loadedPosterUrls.value = new Set();
  }
);

onMounted(async () => {
  clockTimer = setInterval(() => {
    now.value = Date.now();
  }, 30_000);
  if (props.pollOverride) {
    poll.value = props.pollOverride;
    loaded.value = true;
    return;
  }
  try {
    const result = await api.get("/v2/vote/active", { noCatch: true } as any);
    if (result.data?.code === 200) {
      poll.value = (result.data.data ?? null) as VoteActivePoll | null;
      if (props.dismissible && poll.value && typeof window !== "undefined") {
        try {
          dismissed.value = isHomeVoteDismissed(
            window.sessionStorage,
            poll.value.id
          );
        } catch {
          dismissed.value = false;
        }
      }
    }
  } catch {
    poll.value = null;
  } finally {
    loaded.value = true;
  }
});

onBeforeUnmount(() => {
  if (clockTimer) clearInterval(clockTimer);
});
</script>

<style scoped>
.wall-mask-light {
  background: linear-gradient(
    90deg,
    #f3f5f7 0%,
    #f3f5f7 46%,
    rgb(243 245 247 / 80%) 64%,
    rgb(243 245 247 / 18%) 100%
  );
}

.wall-mask-dark {
  background: linear-gradient(
    90deg,
    #18181b 0%,
    #18181b 46%,
    rgb(24 24 27 / 78%) 64%,
    rgb(24 24 27 / 26%) 100%
  );
}

.poster-wall {
  top: 50%;
  left: 50%;
  width: 160%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  filter: saturate(0.98);
  transform: translate(-50%, -50%) rotate(-20deg);
}

.poster-row {
  display: flex;
  flex-wrap: nowrap;
  width: max-content;
  animation-name: vote-wall-scroll;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  will-change: transform;
}

.poster-row-reverse {
  animation-direction: reverse;
}

.poster-tile {
  width: 70px;
  flex: 0 0 70px;
  padding-right: 10px;
}

.poster-card {
  width: 60px;
  height: 90px;
  overflow: hidden;
  border-radius: var(--radius-xs);
  background-color: #d9dde3;
  box-shadow: 0 5px 14px rgb(0 0 0 / 16%);
}

:global(.dark) .poster-card {
  background-color: #3f3f46;
  box-shadow: 0 4px 12px rgb(0 0 0 / 35%);
}

@keyframes vote-wall-scroll {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-25%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .poster-row {
    animation: none;
  }
}

@media (max-width: 639px) {
  .poster-wall {
    width: 175%;
    gap: 10px;
  }

  .poster-tile {
    width: 66px;
    flex-basis: 66px;
    padding-right: 10px;
  }

  .poster-card {
    width: 56px;
    height: 84px;
  }
}
</style>
