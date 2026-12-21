<template>
  <section
    v-if="visible && poll"
    class="relative isolate overflow-hidden rounded-card bg-[#F1F3F6] text-gray-900 dark:bg-zinc-900 dark:text-zinc-100"
    :class="
      variant === 'hero'
        ? 'min-h-[228px] sm:min-h-[280px]'
        : 'min-h-[148px] sm:min-h-[168px]'
    "
  >
    <!-- 45° 旋转的多行动态海报墙，行方向交替、缓慢漂移 -->
    <div class="poster-wall pointer-events-none absolute" aria-hidden="true">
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
          <div
            class="poster-card"
            :style="{ backgroundImage: `url(${tile.url})` }"
          ></div>
        </div>
      </div>
    </div>

    <!-- 渐变遮罩：左侧保证文字可读，右侧逐渐透出海报墙 -->
    <div
      class="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#F1F3F6] via-[#F1F3F6]/90 to-[#F1F3F6]/20 dark:from-zinc-900 dark:via-zinc-900/90 dark:to-zinc-900/15"
      aria-hidden="true"
    ></div>
    <div
      class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#F1F3F6]/85 to-transparent dark:from-zinc-900/85"
      aria-hidden="true"
    ></div>

    <div
      class="relative z-10 flex h-full items-center"
      :class="
        variant === 'hero'
          ? 'px-5 py-6 sm:px-8 sm:py-8 lg:px-10'
          : 'px-4 py-4 sm:px-6 sm:py-5'
      "
    >
      <div
        class="flex min-w-0 flex-col items-start"
        :class="variant === 'hero' ? 'max-w-[86%] sm:max-w-[64%]' : 'max-w-[88%] sm:max-w-[64%]'"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-pill bg-blue-600/10 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
          >
            {{ seasonLabel }}
          </span>
          <span
            class="inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11px] font-medium"
            :class="phaseBadgeClass"
          >
            <span
              v-if="phase === 'open'"
              class="inline-block h-1.5 w-1.5 rounded-pill bg-emerald-500"
            ></span>
            {{ phaseLabel }}
          </span>
        </div>

        <h2
          class="mt-2.5 line-clamp-2 font-bold tracking-tight text-gray-900 dark:text-zinc-50"
          :class="variant === 'hero' ? 'text-lg sm:text-[30px] sm:leading-[1.2]' : 'text-base sm:text-xl'"
        >
          {{ poll.title }}
        </h2>

        <p
          class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-gray-600 dark:text-gray-300 sm:text-sm"
        >
          <span v-if="poll.totalVoters > 0">已有 {{ poll.totalVoters }} 人参与</span>
          <span v-else>{{ poll.optionCount }} 部候选新番</span>
          <span class="opacity-40" aria-hidden="true">·</span>
          <span v-if="poll.totalVoters > 0">{{ poll.optionCount }} 部候选</span>
          <span v-else>点击查看候选</span>
          <span class="opacity-40" aria-hidden="true">·</span>
          <span :class="phase === 'open' ? 'font-medium text-blue-700 dark:text-blue-300' : ''">
            {{ countdownLabel }}
          </span>
        </p>

        <NuxtLink
          :to="`/vote/${poll.id}`"
          class="mt-3.5 inline-flex items-center gap-1.5 rounded-control bg-blue-600 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700 active:scale-95 sm:px-4 sm:text-sm"
        >
          <span>{{ ctaLabel }}</span>
          <svg viewBox="0 0 20 20" fill="currentColor" class="h-3.5 w-3.5">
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
  seasonNameOfMonth,
  shouldShowVoteOnHome,
} from "@lavaanime/shared";
import {
  coverImageQueue,
  hasImageLoaded,
  markImageLoaded,
  type ImageLoadTicket,
} from "~/utils/image-load-queue";

const props = withDefaults(
  defineProps<{
    variant?: "hero" | "compact";
    placement?: "home" | "index";
  }>(),
  { variant: "hero", placement: "index" }
);

const poll = ref<VoteActivePoll | null>(null);
const loaded = ref(false);
const now = ref(Date.now());
const loadedPosters = ref<string[]>([]);

let clockTimer: ReturnType<typeof setInterval> | null = null;
let disposed = false;
let tickets: Array<{ cancel: () => void }> = [];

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
  if (!loaded.value || !poll.value) return false;
  if (props.placement === "home") {
    return shouldShowVoteOnHome(poll.value, now.value);
  }
  return poll.value.showOnIndex;
});

const seasonLabel = computed(() => {
  if (!poll.value) return "";
  return `${poll.value.seasonYear}年${poll.value.seasonMonth}月 · ${seasonNameOfMonth(poll.value.seasonMonth)}新番`;
});

const phaseLabel = computed(() => {
  if (phase.value === "open") {
    return poll.value && poll.value.totalVoters > 0
      ? `进行中 · ${poll.value.totalVoters} 人已投`
      : "投票进行中";
  }
  if (phase.value === "upcoming") return "即将开始";
  return "已截止";
});

const phaseBadgeClass = computed(() => {
  if (phase.value === "open") {
    return "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
  }
  if (phase.value === "upcoming") {
    return "bg-amber-500/10 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300";
  }
  return "bg-zinc-500/10 text-zinc-600 dark:bg-zinc-400/15 dark:text-zinc-300";
});

const countdownLabel = computed(() => {
  if (!poll.value) return "";
  if (phase.value === "open") {
    return `截止倒计时 ${formatVoteRemaining(poll.value.endTime, now.value)}`;
  }
  if (phase.value === "upcoming") {
    return `开始倒计时 ${formatVoteRemaining(poll.value.startTime, now.value)}`;
  }
  return "投票已结束";
});

const ctaLabel = computed(() => {
  if (phase.value === "open") return "立即投票";
  if (phase.value === "upcoming") return "查看投票详情";
  return "查看投票结果";
});

const posterRows = computed(() => {
  const posters = loadedPosters.value;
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
      const base: string[] = [];
      while (base.length < 10) {
        base.push(...group);
      }
      const tiles: Array<{ key: string; url: string }> = [];
      for (let repeat = 0; repeat < 4; repeat += 1) {
        for (let index = 0; index < base.length; index += 1) {
          tiles.push({
            key: `${rowIndex}-${repeat}-${index}`,
            url: base[index],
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

function cancelPosterTickets() {
  for (const item of tickets) item.cancel();
  tickets = [];
}

function queuePoster(url: string) {
  if (hasImageLoaded(url)) {
    loadedPosters.value = [...loadedPosters.value, url];
    return;
  }
  let settled = false;
  let ticket: ImageLoadTicket | null = null;
  const current: { cancel: () => void } = {
    cancel: () => {
      if (settled) return;
      settled = true;
      ticket?.cancel();
    },
  };
  tickets.push(current);
  ticket = coverImageQueue.request(() => {
    if (settled || disposed) return;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (settled) return;
      settled = true;
      ticket?.release("success");
      markImageLoaded(url);
      if (!disposed) loadedPosters.value = [...loadedPosters.value, url];
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      ticket?.release("failure");
    };
    image.src = url;
  });
}

function resetPosters(posters: string[]) {
  cancelPosterTickets();
  loadedPosters.value = [];
  const unique = [...new Set(posters.filter(Boolean))].slice(0, 12);
  for (const url of unique) queuePoster(url);
}

watch(
  [visible, poll],
  ([isVisible, currentPoll]) => {
    if (isVisible && currentPoll) {
      resetPosters(currentPoll.posters ?? []);
    } else {
      cancelPosterTickets();
      loadedPosters.value = [];
    }
  },
  { immediate: true }
);

onMounted(async () => {
  clockTimer = setInterval(() => {
    now.value = Date.now();
  }, 30_000);
  try {
    const result = await api.get("/v2/vote/active", { noCatch: true } as any);
    if (result.data?.code === 200) {
      poll.value = (result.data.data ?? null) as VoteActivePoll | null;
    }
  } catch {
    poll.value = null;
  } finally {
    loaded.value = true;
  }
});

onBeforeUnmount(() => {
  disposed = true;
  if (clockTimer) clearInterval(clockTimer);
  cancelPosterTickets();
});
</script>

<style scoped>
.poster-wall {
  top: 50%;
  left: 50%;
  width: 170%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  transform: translate(-50%, -50%) rotate(-45deg);
}

.poster-row {
  display: flex;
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
  width: 100px;
  flex: 0 0 100px;
  padding-right: 12px;
}

.poster-card {
  width: 88px;
  height: 124px;
  border-radius: var(--radius-control);
  background-color: #d9dde3;
  background-position: center;
  background-size: cover;
  box-shadow: 0 4px 10px rgb(0 0 0 / 12%);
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
    width: 190%;
    gap: 10px;
  }

  .poster-tile {
    width: 80px;
    flex-basis: 80px;
    padding-right: 10px;
  }

  .poster-card {
    width: 70px;
    height: 100px;
  }
}
</style>
