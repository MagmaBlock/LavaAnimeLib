<template>
  <ContainerPageMobileFull>
    <template #head>
      <NavBarTopNav
        title="新番时间表"
        fallback="/"
        inner-class="px-4 sm:px-6 md:px-8"
      >
        <template #trailing>
          <NButton
            secondary
            size="small"
            :loading="loading"
            @click="loadSchedule()"
          >
            <template #icon>
              <Icon name="fluent:arrow-sync-24-regular" />
            </template>
            刷新
          </NButton>
        </template>
      </NavBarTopNav>
    </template>
    <section class="px-4 pb-6 pt-2 text-gray-900 sm:px-0 sm:pt-0 dark:text-gray-100">
      <div
        class="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400"
      >
        <span v-if="data">
          {{ data.season.year }} · {{ data.season.type }} · 以北京时间显示
        </span>
        <span v-else>以北京时间显示</span>
        <span
          v-if="data?.stale"
          class="rounded-xs bg-amber-50 px-1.5 py-0.5 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400"
        >
          当前使用缓存数据
        </span>
      </div>

      <div class="mb-4 flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label
            class="flex cursor-pointer select-none items-center gap-2 text-sm text-gray-600 dark:text-gray-300"
          >
            <NSwitch v-model:value="showUnlisted" size="small" />
            <span>显示站内未收录新番</span>
          </label>
          <label
            v-if="isLoggedIn"
            class="flex cursor-pointer select-none items-center gap-2 text-sm text-gray-600 dark:text-gray-300"
          >
            <NSwitch v-model:value="onlyFollowed" size="small" />
            <span>只看我的追番</span>
          </label>
        </div>

        <div class="flex min-w-0 items-center gap-2">
          <div
            class="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div class="flex w-max items-center gap-2 py-0.5">
              <button
                v-for="day in data?.days ?? []"
                :key="day.weekday"
                type="button"
                class="flex shrink-0 items-center gap-1 rounded-pill px-3 py-1.5 text-sm transition"
                :class="
                  isDayActive(day.weekday)
                    ? 'bg-blue-600 text-white dark:bg-blue-500'
                    : 'surface-control text-gray-600 dark:text-gray-300'
                "
                @click="selectWeekday(day.weekday)"
              >
                <span>{{ day.label }}</span>
                <span
                  v-if="day.isToday"
                  class="text-[10px]"
                  :class="
                    isDayActive(day.weekday)
                      ? 'text-blue-100'
                      : 'text-blue-600 dark:text-blue-400'
                  "
                >
                  今天
                </span>
              </button>
              <button
                v-if="hasUnscheduled"
                type="button"
                class="shrink-0 rounded-pill px-3 py-1.5 text-sm transition"
                :class="
                  isDayActive('unscheduled')
                    ? 'bg-blue-600 text-white dark:bg-blue-500'
                    : 'surface-control text-gray-600 dark:text-gray-300'
                "
                @click="selectWeekday('unscheduled')"
              >
                待定
              </button>
            </div>
          </div>
          <button
            type="button"
            class="shrink-0 rounded-pill px-3 py-1.5 text-sm transition"
            :class="
              showWeek
                ? 'bg-blue-600 text-white dark:bg-blue-500'
                : 'surface-control text-gray-600 dark:text-gray-300'
            "
            @click="toggleWeekView"
          >
            {{ showWeek ? "单日" : "全周" }}
          </button>
        </div>
      </div>

      <div
        v-if="errorMessage && data"
        class="mb-3 rounded-control bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
      >
        {{ errorMessage }}
      </div>

      <div
        v-if="errorMessage && !data"
        class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/80 rounded-card"
      >
        <div class="text-sm text-gray-500 dark:text-gray-400">{{ errorMessage }}</div>
        <NButton secondary size="small" class="mt-3" @click="loadSchedule()">
          重试
        </NButton>
      </div>

      <template v-else-if="loading && !data">
        <div
          class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
        >
          <div
            v-for="n in 10"
            :key="n"
            class="surface-card bg-[#F4F5F7] p-2 dark:bg-zinc-800/80 rounded-card"
          >
            <div
              class="surface-placeholder relative aspect-w-2 aspect-h-3 w-full overflow-hidden rounded-control dark:bg-zinc-700"
            ></div>
            <div
              class="surface-placeholder mt-2 h-4 w-3/4 rounded-xs dark:bg-zinc-700"
            ></div>
            <div
              class="surface-placeholder mt-1.5 h-3 w-1/2 rounded-xs dark:bg-zinc-700"
            ></div>
          </div>
        </div>
      </template>

      <div v-else-if="data && showWeek" class="space-y-5">
        <section v-for="day in data.days" :key="day.weekday">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h2 class="text-base font-medium">{{ day.label }}</h2>
            <span class="text-xs text-gray-500 dark:text-gray-400">
              {{ formatDateLabel(day.date) }}
            </span>
            <span
              v-if="day.isToday"
              class="rounded-xs bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
            >
              今天
            </span>
            <span class="text-xs text-gray-400">
              {{ getFilteredItems(day.items).length }} 部
            </span>
          </div>
          <div
            v-if="getFilteredItems(day.items).length"
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
          >
            <AiringScheduleCard
              v-for="item in getFilteredItems(day.items)"
              :key="itemKey(item)"
              :item="item"
            />
          </div>
          <div
            v-else
            class="surface-card bg-[#F4F5F7] px-4 py-5 text-center text-xs text-gray-400 dark:bg-zinc-800/80 rounded-card"
          >
            当天暂无放送
          </div>
        </section>

        <section v-if="filteredUnscheduled.length">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h2 class="text-base font-medium">待定</h2>
            <span class="text-xs text-gray-400">
              {{ filteredUnscheduled.length }} 部
            </span>
          </div>
          <div
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
          >
            <AiringScheduleCard
              v-for="item in filteredUnscheduled"
              :key="itemKey(item)"
              :item="item"
            />
          </div>
        </section>
      </div>

      <div v-else-if="data">
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <h2 class="text-base font-medium">{{ activeDayTitle }}</h2>
          <span
            v-if="activeDay?.date"
            class="text-xs text-gray-500 dark:text-gray-400"
          >
            {{ formatDateLabel(activeDay.date) }}
          </span>
          <span
            v-if="activeDay?.isToday"
            class="rounded-xs bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
          >
            今天
          </span>
          <span class="text-xs text-gray-400">{{ activeItems.length }} 部</span>
        </div>

        <div
          v-if="activeItems.length"
          class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5"
        >
          <AiringScheduleCard
            v-for="item in activeItems"
            :key="itemKey(item)"
            :item="item"
          />
        </div>
        <div
          v-else
          class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/80 rounded-card"
        >
          <NEmpty :description="emptyDescription" />
          <div class="mt-3 flex flex-wrap justify-center gap-2">
            <NButton v-if="!showWeek" secondary size="small" @click="showWeek = true">
              查看全周
            </NButton>
            <NButton
              v-if="onlyFollowed"
              secondary
              size="small"
              @click="onlyFollowed = false"
            >
              取消只看追番
            </NButton>
            <NButton
              v-if="!showUnlisted"
              secondary
              size="small"
              @click="showUnlisted = true"
            >
              显示站内未收录新番
            </NButton>
          </div>
        </div>
      </div>
    </section>
  </ContainerPageMobileFull>
</template>

<script setup>
import {
  filterScheduleItems,
  formatDateLabel,
  getDefaultWeekday,
} from "~/utils/airing-schedule";

useHead({ title: "新番时间表" });

const userStore = useUser();
const isLoggedIn = computed(() => Boolean(userStore.userInfo?.id));

const data = ref(null);
const loading = ref(true);
const errorMessage = ref("");
const showUnlisted = ref(false);
const onlyFollowed = ref(false);
const selectedDay = ref(1);
const showWeek = ref(false);
const initialized = ref(false);

let requestSeq = 0;

const filteredUnscheduled = computed(() =>
  filterScheduleItems(data.value?.unscheduled ?? [], {
    showUnlisted: showUnlisted.value,
    onlyFollowed: onlyFollowed.value,
  })
);

const hasUnscheduled = computed(
  () =>
    filterScheduleItems(data.value?.unscheduled ?? [], {
      showUnlisted: showUnlisted.value,
    }).length > 0
);

const activeDay = computed(() => {
  if (!data.value || typeof selectedDay.value !== "number") return null;
  return data.value.days.find((day) => day.weekday === selectedDay.value) ?? null;
});

const activeItems = computed(() => {
  if (selectedDay.value === "unscheduled") return filteredUnscheduled.value;
  return filterScheduleItems(activeDay.value?.items ?? [], {
    showUnlisted: showUnlisted.value,
    onlyFollowed: onlyFollowed.value,
  });
});

const activeDayTitle = computed(() => {
  if (selectedDay.value === "unscheduled") return "放送日待定";
  return activeDay.value?.label ?? "";
});

const totalItemsCount = computed(() => {
  if (!data.value) return 0;
  const dayCount = data.value.days.reduce(
    (sum, day) => sum + day.items.length,
    0
  );
  return dayCount + (data.value.unscheduled?.length ?? 0);
});

const emptyDescription = computed(() => {
  if (onlyFollowed.value) return "当前筛选下没有你的追番";
  if (!showUnlisted.value && totalItemsCount.value === 0) {
    return "本季站内暂无可看新番，可打开「显示站内未收录新番」";
  }
  if (selectedDay.value === "unscheduled") return "暂无放送日待定的番剧";
  if (activeDay.value?.isToday) return "今天没有放送的番剧";
  if (!showUnlisted.value) {
    return "这一天暂无站内可看的番剧，可打开「显示站内未收录新番」";
  }
  return "这一天没有放送安排";
});

function getFilteredItems(items) {
  return filterScheduleItems(items, {
    showUnlisted: showUnlisted.value,
    onlyFollowed: onlyFollowed.value,
  });
}

function isDayActive(weekday) {
  return !showWeek.value && selectedDay.value === weekday;
}

function selectWeekday(weekday) {
  selectedDay.value = weekday;
  showWeek.value = false;
}

function toggleWeekView() {
  showWeek.value = !showWeek.value;
}

function itemKey(item) {
  return `${item.inSite ? "site" : "bgm"}-${item.animeId ?? item.bgmid ?? item.name}`;
}

async function loadSchedule() {
  const seq = ++requestSeq;
  loading.value = true;
  errorMessage.value = "";
  try {
    const result = await api.get("/v2/anime/airing-schedule/get", {
      params: { scope: showUnlisted.value ? "all" : "site" },
      noCatch: true,
    });
    if (seq !== requestSeq) return;
    if (result.data?.code === 200) {
      data.value = result.data.data;
      if (!initialized.value) {
        selectedDay.value = getDefaultWeekday(data.value);
        initialized.value = true;
      } else if (
        typeof selectedDay.value === "number" &&
        !data.value.days.some((day) => day.weekday === selectedDay.value)
      ) {
        selectedDay.value = getDefaultWeekday(data.value);
      }
    } else {
      errorMessage.value = "获取新番时间表失败，请稍后重试";
    }
  } catch (error) {
    if (seq !== requestSeq) return;
    console.error(error);
    errorMessage.value = "获取新番时间表失败，请稍后重试";
  } finally {
    if (seq === requestSeq) loading.value = false;
  }
}

watch(showUnlisted, () => {
  loadSchedule();
});

watch(hasUnscheduled, (value) => {
  if (!value && selectedDay.value === "unscheduled") {
    selectedDay.value = getDefaultWeekday(data.value);
  }
});

watch(isLoggedIn, (value) => {
  if (!value) onlyFollowed.value = false;
});

loadSchedule();
</script>
