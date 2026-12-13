<template>
  <div>
    <div class="mb-6 px-3">
      <div class="text-sm text-gray-500 dark:text-gray-400">概览</div>
      <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">实时在线</h1>
    </div>

    <NCard :bordered="false" class="!rounded-xl mb-4" size="small">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div class="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <NSwitch v-model:value="autoRefresh" size="small" />
          <span>自动刷新</span>
          <span class="text-xs text-gray-400">（10 秒）</span>
        </div>
        <NButton secondary size="small" :loading="loading" @click="refresh">立即刷新</NButton>
        <span class="text-xs text-gray-400">更新于 {{ updatedText }}</span>
        <span class="ml-auto text-xs text-gray-400">
          实时数据存在内存，服务重启后清零；历史峰值持久保留
        </span>
      </div>
      <div v-if="errorMessage" class="mt-2 text-xs text-amber-600 dark:text-amber-400">
        {{ errorMessage }}
      </div>
    </NCard>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-4">
      <NCard :bordered="false" class="!rounded-xl">
        <NSpace align="center" :wrap="false">
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-900/30"
          >
            <Icon
              icon="fluent:eye-24-regular"
              class="text-blue-600 dark:text-blue-400"
              width="22"
              height="22"
            />
          </div>
          <div class="min-w-0">
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ summary?.total ?? "—" }}
            </div>
            <div class="truncate text-sm text-gray-500 dark:text-gray-400">
              在线总人数
            </div>
            <div class="truncate text-xs text-gray-400">
              登录 {{ summary?.users ?? 0 }} · 游客 {{ summary?.guests ?? 0 }}
            </div>
          </div>
        </NSpace>
      </NCard>

      <NCard :bordered="false" class="!rounded-xl">
        <NSpace align="center" :wrap="false">
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-900/30"
          >
            <Icon
              icon="fluent:people-24-regular"
              class="text-emerald-600 dark:text-emerald-400"
              width="22"
              height="22"
            />
          </div>
          <div class="min-w-0">
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ summary?.users ?? "—" }}
            </div>
            <div class="truncate text-sm text-gray-500 dark:text-gray-400">登录用户</div>
            <div class="truncate text-xs text-gray-400">
              {{ summary?.sessions ?? 0 }} 个标签页
            </div>
          </div>
        </NSpace>
      </NCard>

      <NCard :bordered="false" class="!rounded-xl">
        <NSpace align="center" :wrap="false">
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-violet-50 dark:bg-violet-900/30"
          >
            <Icon
              icon="fluent:movies-and-tv-24-regular"
              class="text-violet-600 dark:text-violet-400"
              width="22"
              height="22"
            />
          </div>
          <div class="min-w-0">
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ summary?.playing ?? "—" }}
            </div>
            <div class="truncate text-sm text-gray-500 dark:text-gray-400">正在播放</div>
            <div class="truncate text-xs text-gray-400">至少一个会话在播放</div>
          </div>
        </NSpace>
      </NCard>

      <NCard :bordered="false" class="!rounded-xl">
        <NSpace align="center" :wrap="false">
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-900/30"
          >
            <Icon
              icon="fluent:collections-24-regular"
              class="text-amber-600 dark:text-amber-400"
              width="22"
              height="22"
            />
          </div>
          <div class="min-w-0">
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ summary?.animeCount ?? "—" }}
            </div>
            <div class="truncate text-sm text-gray-500 dark:text-gray-400">活跃番剧</div>
            <div class="truncate text-xs text-gray-400">当前有人正在播放</div>
          </div>
        </NSpace>
      </NCard>
    </div>

    <NCard :bordered="false" class="!rounded-xl mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-sm font-medium text-gray-800 dark:text-gray-200">
            近 24 小时在线趋势
          </span>
          <div class="flex flex-wrap items-center gap-2">
            <NTag size="small" :bordered="false" type="info">
              24h 峰值 {{ peak24hText }}
            </NTag>
            <NTag size="small" :bordered="false">
              历史最高 {{ allTimePeakText }}
            </NTag>
          </div>
        </div>
      </template>

      <AdminPresenceTrendChart :points="history?.points ?? []" />
    </NCard>

    <NCard :bordered="false" class="!rounded-xl mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-sm font-medium text-gray-800 dark:text-gray-200">在线用户</span>
          <span class="text-xs text-gray-400">
            播放中优先 · 共 {{ userList?.total ?? 0 }} 人
          </span>
        </div>
      </template>

      <NSpin :show="loading && !userList">
        <div v-if="items.length === 0" class="py-10">
          <NEmpty description="当前没有登录用户在线" />
        </div>
        <div v-else class="divide-y divide-gray-100 dark:divide-zinc-800">
          <AdminOnlineUserItem
            v-for="item in items"
            :key="item.userId"
            :item="item"
            :now="now"
          />
        </div>
      </NSpin>
    </NCard>
  </div>
</template>

<script lang="ts" setup>
import { NButton, NCard, NEmpty, NSpace, NSpin, NSwitch, NTag } from "naive-ui";
import { Icon } from "@iconify/vue";
import dayjs from "dayjs";
import { useIntervalFn } from "@vueuse/core";

definePageMeta({
  layout: "admin",
});

useHead({ title: "实时在线" });

const {
  summary,
  userList,
  history,
  loading,
  lastUpdatedAt,
  errorMessage,
  autoRefresh,
  refresh,
} = useAdminPresence({ users: true, history: true });

const items = computed(() => userList.value?.items ?? []);

const now = ref(Date.now());
useIntervalFn(() => {
  now.value = Date.now();
}, 1000);

const updatedText = computed(() =>
  lastUpdatedAt.value ? dayjs(lastUpdatedAt.value).format("HH:mm:ss") : "—"
);

const peak24hText = computed(() => {
  const peak = history.value?.peak24h ?? summary.value?.peak24h;
  if (!peak) return "暂无";
  return `${peak.total} 人 · ${dayjs(peak.recordedAt).format("MM-DD HH:mm")}`;
});

const allTimePeakText = computed(() => {
  const peak = history.value?.allTimePeak ?? summary.value?.allTimePeak;
  if (!peak) return "暂无";
  return `${peak.total} 人 · ${dayjs(peak.recordedAt).format("YYYY-MM-DD HH:mm")}`;
});
</script>
