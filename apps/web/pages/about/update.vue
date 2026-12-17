<template>
  <ContainerPage>
    <template #head>
      <NavBarTopNav title="更新日志" />
    </template>

    <div class="mx-auto w-full max-w-3xl">
      <!-- 页头 -->
      <header class="mb-5 flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
            更新日志
          </h1>
          <p class="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            熔岩番剧库最近的功能迭代与问题修复
          </p>
        </div>
        <a
          :href="CHANGELOG_REPO_URL"
          target="_blank"
          rel="noopener noreferrer"
          class="surface-control inline-flex shrink-0 items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs font-medium text-zinc-600 transition dark:text-zinc-300"
        >
          <Icon name="material-symbols:code" size="16" />
          GitHub 仓库
        </a>
      </header>

      <!-- 筛选胶囊 -->
      <div
        class="mb-4 flex flex-nowrap gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <button
          v-for="filter in CHANGELOG_FILTERS"
          :key="filter.key"
          type="button"
          class="shrink-0 whitespace-nowrap rounded-pill px-3.5 py-1.5 text-sm transition"
          :class="
            activeFilter === filter.key
              ? 'bg-blue-100 font-medium text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
              : 'bg-[#F0F1F3] text-zinc-600 hover:bg-[#E6E8EC] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
          "
          @click="activeFilter = filter.key"
        >
          {{ filter.label }}
        </button>
      </div>

      <!-- 加载骨架 -->
      <div v-if="loading" class="space-y-3">
        <div
          v-for="index in 4"
          :key="index"
          class="surface-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/70 rounded-card"
        >
          <div class="flex gap-2">
            <NSkeleton height="18px" width="56px" round />
            <NSkeleton height="18px" width="44px" round />
          </div>
          <NSkeleton class="mt-3" height="20px" width="82%" />
          <NSkeleton class="mt-2" height="16px" width="100%" />
          <NSkeleton class="mt-1.5" height="16px" width="92%" />
          <NSkeleton class="mt-1.5" height="16px" width="70%" />
        </div>
      </div>

      <!-- 错误 / 限流 -->
      <div
        v-else-if="errorMessage"
        class="surface-card bg-[#F4F5F7] p-6 text-center dark:bg-zinc-800/70 rounded-card"
      >
        <Icon
          name="material-symbols:cloud-offline-outline"
          size="28"
          class="mx-auto text-zinc-400"
        />
        <p class="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
          {{ errorMessage }}
        </p>
        <button
          type="button"
          class="surface-control mt-4 inline-flex items-center gap-1.5 rounded-pill px-4 py-1.5 text-sm font-medium text-blue-600 dark:text-blue-300"
          @click="load"
        >
          <Icon name="material-symbols:refresh" size="16" />
          重试
        </button>
      </div>

      <!-- 空态 -->
      <div
        v-else-if="!visibleGroups.length"
        class="surface-card bg-[#F4F5F7] p-10 text-center dark:bg-zinc-800/70 rounded-card"
      >
        <Icon
          name="material-symbols:inbox-outline"
          size="28"
          class="mx-auto text-zinc-400"
        />
        <p class="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          没有符合条件的更新
        </p>
      </div>

      <!-- 按日期分组的更新列表 -->
      <div v-else class="space-y-6">
        <section v-for="group in visibleGroups" :key="group.key">
          <h2
            class="mb-2 px-1 text-sm font-medium text-zinc-500 dark:text-zinc-400"
          >
            {{ group.label }}
          </h2>
          <div class="space-y-3">
            <AboutChangelogEntry
              v-for="entry in group.entries"
              :key="entry.sha"
              :entry="entry"
            />
          </div>
        </section>
      </div>

      <!-- 页脚 -->
      <div class="mb-2 mt-8 text-center">
        <a
          :href="`${CHANGELOG_REPO_URL}/commits/main`"
          target="_blank"
          rel="noopener noreferrer"
          class="text-sm text-zinc-500 transition hover:text-blue-600 dark:text-zinc-400 dark:hover:text-blue-400"
        >
          查看完整提交记录 ↗
        </a>
      </div>
    </div>
  </ContainerPage>
</template>

<script setup lang="ts">
import axios from "axios";
import { computed, onMounted, ref } from "vue";
import {
  buildChangelogEntries,
  CHANGELOG_FILTERS,
  CHANGELOG_REPO,
  CHANGELOG_REPO_URL,
  filterChangelogEntries,
  groupChangelogByDate,
  type ChangelogEntry,
  type ChangelogFilterKey,
} from "~/utils/changelog";

const COMMITS_API = `https://api.github.com/repos/${CHANGELOG_REPO}/commits`;
const PER_PAGE = 40;

useHead({ title: "更新日志" });

const commits = ref<ChangelogEntry[]>([]);
const loading = ref(true);
const errorMessage = ref("");
const activeFilter = ref<ChangelogFilterKey>("all");

const visibleGroups = computed(() =>
  groupChangelogByDate(
    filterChangelogEntries(commits.value, activeFilter.value),
  ),
);

function formatResetTime(resetHeader: unknown): string {
  const resetSeconds = Number(resetHeader);
  if (!Number.isFinite(resetSeconds) || resetSeconds <= 0) return "";
  const date = new Date(resetSeconds * 1000);
  const pad = (value: number) => value.toString().padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function load() {
  loading.value = true;
  errorMessage.value = "";
  try {
    const response = await axios.get(COMMITS_API, {
      params: { per_page: PER_PAGE },
      headers: { Accept: "application/vnd.github+json" },
    });
    commits.value = buildChangelogEntries(response.data, CHANGELOG_REPO);
  } catch (error) {
    commits.value = [];
    if (axios.isAxiosError(error)) {
      const status = error.response?.status ?? 0;
      const remaining = error.response?.headers?.["x-ratelimit-remaining"];
      if ((status === 403 || status === 429) && String(remaining) === "0") {
        const reset = formatResetTime(
          error.response?.headers?.["x-ratelimit-reset"],
        );
        errorMessage.value = reset
          ? `GitHub 接口访问频率已达上限，请在 ${reset} 后重试。`
          : "GitHub 接口访问频率已达上限，请稍后重试。";
      } else {
        errorMessage.value = "暂时无法获取更新记录，请检查网络后重试。";
      }
    } else {
      errorMessage.value = "暂时无法获取更新记录，请检查网络后重试。";
    }
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>
