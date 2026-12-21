<template>
  <section
    v-if="visible && poll"
    class="relative isolate h-[128px] w-full max-w-[380px] overflow-hidden rounded-card bg-[#F3F5F7] text-gray-900 dark:bg-zinc-900 dark:text-zinc-100 sm:h-[136px] sm:max-w-[400px]"
  >
    <!-- 20° 旋转的三行动态海报墙，行方向交替、缓慢漂移 -->
    <div
      class="poster-wall pointer-events-none absolute opacity-25 dark:opacity-35"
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
          <div
            class="poster-card"
            :style="{ backgroundImage: `url(${tile.url})` }"
          ></div>
        </div>
      </div>
    </div>

    <!-- 渐变遮罩：左侧 56% 干净留白托底文字，右侧轻透出海报墙 -->
    <div class="wall-mask-light pointer-events-none absolute inset-0 dark:hidden" aria-hidden="true"></div>
    <div class="wall-mask-dark pointer-events-none absolute inset-0 hidden dark:block" aria-hidden="true"></div>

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
  if (hasVoted.value) {
    return `已投 ${current.userVotedCount} 部 · 截止前可修改`;
  }
  if (
    current.showLiveVotes === false ||
    current.totalVoters === null ||
    current.totalVoters === 0
  ) {
    return `${current.optionCount} 部候选 · 最多选 ${current.maxVotes} 部`;
  }
  return `${current.totalVoters} 人已参与 · ${current.optionCount} 部候选`;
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
.wall-mask-light {
  background: linear-gradient(
    90deg,
    #f3f5f7 0%,
    #f3f5f7 56%,
    rgb(243 245 247 / 86%) 72%,
    rgb(243 245 247 / 22%) 100%
  );
}

.wall-mask-dark {
  background: linear-gradient(
    90deg,
    #18181b 0%,
    #18181b 56%,
    rgb(24 24 27 / 82%) 72%,
    rgb(24 24 27 / 28%) 100%
  );
}

.poster-wall {
  top: 50%;
  left: 50%;
  width: 160%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  filter: saturate(0.75);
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
  width: 70px;
  flex: 0 0 70px;
  padding-right: 10px;
}

.poster-card {
  width: 60px;
  height: 90px;
  border-radius: var(--radius-xs);
  background-color: #d9dde3;
  background-position: center;
  background-size: cover;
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
