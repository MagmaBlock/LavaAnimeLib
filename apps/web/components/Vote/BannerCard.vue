<template>
  <section
    v-if="visible && poll"
    class="relative isolate min-h-[116px] w-full max-w-[380px] overflow-hidden rounded-card bg-[#F1F3F6] text-gray-900 dark:bg-zinc-900 dark:text-zinc-100 sm:min-h-[128px] sm:max-w-[400px]"
  >
    <!-- 20° 旋转的三行动态海报墙，行方向交替、缓慢漂移 -->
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

    <div class="relative z-10 flex min-h-[116px] items-center px-4 py-3 sm:min-h-[128px] sm:px-5 sm:py-3.5">
      <div class="flex min-w-0 max-w-[82%] flex-col items-start sm:max-w-[78%]">
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            class="inline-flex items-center gap-1 rounded-pill bg-blue-600/10 px-2 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
          >
            {{ seasonLabel }}
          </span>
          <span
            class="inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-[10px] font-medium"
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
          class="mt-1.5 line-clamp-2 text-[15px] font-bold leading-snug tracking-tight text-gray-900 dark:text-zinc-50 sm:text-lg"
        >
          {{ poll.title }}
        </h2>

        <div class="mt-1.5 flex w-full items-center justify-between gap-2">
          <p
            class="min-w-0 truncate text-[11px] leading-tight text-gray-600 dark:text-gray-300 sm:text-xs"
            :title="countdownLabel"
          >
            <span v-if="poll.totalVoters !== null && poll.totalVoters > 0">已有 {{ poll.totalVoters }} 人参与</span>
            <span v-else>{{ poll.optionCount }} 部候选</span>
            <span class="mx-1 opacity-40" aria-hidden="true">·</span>
            <span :class="phase === 'open' ? 'font-medium text-blue-700 dark:text-blue-300' : ''">
              {{ shortCountdownLabel }}
            </span>
          </p>

          <NuxtLink
            :to="`/vote/${poll.id}`"
            class="inline-flex shrink-0 items-center gap-1 rounded-control bg-blue-600 px-2 py-1 text-[10px] font-medium text-white shadow-sm transition hover:bg-blue-700 active:scale-95 sm:px-2.5 sm:py-1.5 sm:text-[11px]"
          >
            <span>{{ ctaLabel }}</span>
            <svg viewBox="0 0 20 20" fill="currentColor" class="h-3 w-3">
              <path
                fill-rule="evenodd"
                d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                clip-rule="evenodd"
              />
            </svg>
          </NuxtLink>
        </div>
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
  if (phase.value === "open") return "投票进行中";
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

const ctaLabel = computed(() => {
  if (phase.value === "open") return "去投票";
  if (phase.value === "upcoming") return "看详情";
  return "看结果";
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
  width: 160%;
  display: flex;
  flex-direction: column;
  gap: 7px;
  transform: translate(-50%, -50%) rotate(-20deg);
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
  width: 38px;
  flex: 0 0 38px;
  padding-right: 6px;
}

.poster-card {
  width: 30px;
  height: 45px;
  border-radius: var(--radius-xs);
  background-color: #d9dde3;
  background-position: center;
  background-size: cover;
  box-shadow: 0 2px 6px rgb(0 0 0 / 12%);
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
    gap: 6px;
  }

  .poster-tile {
    width: 35px;
    flex-basis: 35px;
    padding-right: 5px;
  }

  .poster-card {
    width: 29px;
    height: 43px;
  }
}
</style>
