<template>
  <div class="grid gap-4 xl:grid-cols-5">
    <!-- 实时排行 + 一键复制 -->
    <NCard :bordered="false" class="xl:col-span-3">
      <template #header>
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span class="text-base font-semibold">实时票数排行</span>
          <span class="text-xs text-gray-500 dark:text-gray-400">
            共 {{ visibleCount }} 部展示中候选 · {{ detail.totalVoters }} 人参与
          </span>
        </div>
      </template>
      <template #header-extra>
        <span v-if="refreshing" class="text-xs text-gray-400">刷新中…</span>
      </template>

      <div
        class="flex flex-col gap-3 rounded-card bg-white/70 p-3 dark:bg-zinc-800/60 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="min-w-0">
          <div class="text-sm font-medium text-gray-800 dark:text-zinc-100">
            一键复制前 N 名名单
          </div>
          <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            每行包含名次、标题、BgmID 与票数，默认忽略已隐藏的候选
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <span class="text-sm text-gray-600 dark:text-gray-300">前</span>
          <NInputNumber
            v-model:value="topCount"
            :min="1"
            :max="500"
            :precision="0"
            class="!w-[96px]"
          />
          <span class="text-sm text-gray-600 dark:text-gray-300">名</span>
          <NButton type="primary" @click="copyTopList">
            <template #icon>
              <svg viewBox="0 0 20 20" fill="currentColor" class="h-4 w-4">
                <path
                  fill-rule="evenodd"
                  d="M15.988 3.012A2.25 2.25 0 0 1 18 5.25v6.5A2.25 2.25 0 0 1 15.75 14H13.5v-1.5h2.25a.75.75 0 0 0 .75-.75v-6.5a.75.75 0 0 0-.75-.75h-6.5a.75.75 0 0 0-.75.75v1.088a2.25 2.25 0 0 0-1.5 0V5.25A2.25 2.25 0 0 1 9.25 3h6.5c.09 0 .175.004.238.012ZM4.5 7.25A2.25 2.25 0 0 0 2.25 9.5v6.25A2.25 2.25 0 0 0 4.5 18h6.5a2.25 2.25 0 0 0 2.25-2.25V9.5a2.25 2.25 0 0 0-2.25-2.25h-6.5Z"
                  clip-rule="evenodd"
                />
              </svg>
            </template>
            复制名单
          </NButton>
        </div>
      </div>
      <pre
        v-if="previewText"
        class="mt-2 max-h-28 overflow-auto whitespace-pre-wrap rounded-control bg-white/50 px-3 py-2 text-[11px] leading-relaxed text-gray-500 dark:bg-zinc-800/40 dark:text-gray-400"
      >{{ previewText }}</pre>

      <div v-if="rankedOptions.length === 0" class="mt-4 rounded-card bg-white/60 px-4 py-10 dark:bg-zinc-800/40">
        <NEmpty description="暂无展示中的候选番剧" />
      </div>
      <div v-else class="mt-3 space-y-2">
        <div
          v-for="(option, index) in rankedOptions"
          :key="option.id"
          class="flex items-center gap-3 rounded-card bg-white/70 p-2.5 dark:bg-zinc-800/60"
        >
          <div class="flex w-7 shrink-0 justify-center sm:w-8">
            <span
              v-if="index < 3"
              class="grid h-7 w-7 place-items-center rounded-pill text-xs font-bold"
              :class="
                index === 0
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                  : index === 1
                    ? 'bg-slate-200 text-slate-700 dark:bg-zinc-500/40 dark:text-zinc-100'
                    : 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
              "
            >
              {{ index + 1 }}
            </span>
            <span v-else class="text-sm font-semibold tabular-nums text-gray-400 dark:text-zinc-500">
              {{ index + 1 }}
            </span>
          </div>
          <div class="h-[60px] w-[42px] shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-700">
            <UniLazyImage :src="option.poster" :alt="option.title" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="line-clamp-1 text-sm font-medium text-gray-900 dark:text-zinc-100">
                {{ option.title }}
              </span>
            </div>
            <div class="mt-1 flex items-center gap-2">
              <div class="h-1.5 flex-1 overflow-hidden rounded-xs bg-black/5 dark:bg-white/10">
                <div
                  class="h-full rounded-xs bg-blue-500"
                  :style="{ width: barWidth(option.voteCount) }"
                ></div>
              </div>
              <span class="w-9 shrink-0 text-right text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                {{ votePercent(option.voteCount) }}%
              </span>
            </div>
          </div>
          <div class="shrink-0 text-right">
            <div class="text-base font-semibold tabular-nums text-blue-600 dark:text-blue-400">
              {{ option.voteCount }}
            </div>
            <div class="text-[11px] leading-none text-gray-500 dark:text-gray-400">票</div>
          </div>
        </div>
      </div>
    </NCard>

    <!-- 用户投票与备注 -->
    <NCard :bordered="false" class="xl:col-span-2">
      <template #header>
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span class="text-base font-semibold">用户投票与备注</span>
          <span class="text-xs text-gray-500 dark:text-gray-400">
            {{ ballots.length }} 条有效选票
          </span>
        </div>
      </template>

      <div v-if="ballots.length === 0" class="rounded-card bg-white/60 px-4 py-10 dark:bg-zinc-800/40">
        <NEmpty description="还没有用户提交投票" />
      </div>
      <div v-else class="space-y-2.5">
        <div
          v-for="ballot in ballots"
          :key="ballot.userId"
          class="rounded-card bg-white/70 p-3 dark:bg-zinc-800/60"
        >
          <div class="flex items-center gap-2.5">
            <div
              class="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-pill bg-blue-50 text-xs font-semibold text-blue-600 dark:bg-blue-950/60 dark:text-blue-300"
            >
              <span>{{ ballot.userName.slice(0, 1).toUpperCase() }}</span>
              <img
                v-if="ballot.avatarUrl && !brokenAvatarIds.includes(ballot.userId)"
                :src="ballot.avatarUrl"
                :alt="ballot.userName"
                loading="lazy"
                class="absolute inset-0 h-full w-full object-cover"
                @error="markAvatarBroken(ballot.userId)"
              />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="truncate text-sm font-medium text-gray-900 dark:text-zinc-100">
                  {{ ballot.userName }}
                </span>
                <span
                  class="shrink-0 rounded-pill bg-blue-600/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
                >
                  已选 {{ ballot.optionCount }} 部
                </span>
              </div>
              <div class="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                更新于 {{ formatVoteDateTime(ballot.updatedAt) }}
              </div>
            </div>
          </div>
          <div
            v-if="ballot.remark.trim()"
            class="mt-2.5 whitespace-pre-line rounded-control bg-[#F4F5F7] px-3 py-2 text-xs leading-relaxed text-gray-700 dark:bg-zinc-900/70 dark:text-zinc-200"
          >
            {{ ballot.remark }}
          </div>
          <div v-else class="mt-2 text-xs text-gray-400 dark:text-gray-500">未填写备注</div>
        </div>
      </div>
    </NCard>
  </div>
</template>

<script lang="ts" setup>
import type { AdminVotePollDetailData } from "@lavaanime/shared";
import {
  rankVoteOptions,
  VOTE_DEFAULT_PLANNED_COUNT,
} from "@lavaanime/shared";
import {
  buildTopNVoteList,
  formatVoteDateTime,
} from "~/utils/vote-admin";

const props = withDefaults(
  defineProps<{
    detail: AdminVotePollDetailData;
    refreshing?: boolean;
  }>(),
  { refreshing: false }
);

const message = useMessage();

const topCount = ref<number | null>(
  props.detail.poll.plannedCount ?? VOTE_DEFAULT_PLANNED_COUNT
);
const brokenAvatarIds = ref<number[]>([]);

const options = computed(() => props.detail.options);
const visibleOptions = computed(() =>
  options.value.filter((option) => !option.hidden)
);
const visibleCount = computed(() => visibleOptions.value.length);
const rankedOptions = computed(() => rankVoteOptions(visibleOptions.value));
const ballots = computed(() => props.detail.ballots);
const totalVoteSum = computed(() =>
  visibleOptions.value.reduce((sum, option) => sum + option.voteCount, 0)
);

const previewText = computed(() => {
  const count = Math.max(1, Math.floor(topCount.value ?? VOTE_DEFAULT_PLANNED_COUNT));
  const lines = buildTopNVoteList(options.value, count).split("\n").filter(Boolean);
  if (lines.length === 0) return "";
  const preview = lines.slice(0, 3).join("\n");
  return lines.length > 3 ? `${preview}\n… 共 ${lines.length} 行` : preview;
});

watch(
  () => props.detail.poll.id,
  () => {
    topCount.value = props.detail.poll.plannedCount ?? VOTE_DEFAULT_PLANNED_COUNT;
    brokenAvatarIds.value = [];
  }
);

function votePercent(votes: number) {
  if (!totalVoteSum.value) return 0;
  return Math.round((votes / totalVoteSum.value) * 100);
}

function barWidth(votes: number) {
  if (!totalVoteSum.value || votes <= 0) return "0%";
  return `${Math.max(2, (votes / totalVoteSum.value) * 100)}%`;
}

function markAvatarBroken(userId: number) {
  if (!brokenAvatarIds.value.includes(userId)) {
    brokenAvatarIds.value = [...brokenAvatarIds.value, userId];
  }
}

function fallbackCopy(text: string): boolean {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

async function copyTopList() {
  const count = Math.max(1, Math.floor(topCount.value ?? VOTE_DEFAULT_PLANNED_COUNT));
  const text = buildTopNVoteList(options.value, count);
  if (!text) {
    message.warning("暂无可复制的展示中候选番");
    return;
  }
  const copied = await (async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // 权限受限时回退到 execCommand
    }
    return fallbackCopy(text);
  })();
  if (!copied) {
    message.error("复制失败，请检查浏览器剪贴板权限");
    return;
  }
  const copiedCount = text.split("\n").filter(Boolean).length;
  message.success(`已复制前 ${copiedCount} 名名单（含 BgmID、标题与票数）`);
}
</script>
