<template>
  <section class="min-w-0">
    <!-- 分区标题 -->
    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="text-lg font-medium">观看历史</h2>
      <div class="flex items-center gap-2">
        <NButton
          secondary
          round
          size="small"
          :disabled="loading"
          aria-label="刷新观看历史"
          @click="buildPage"
        >
          <template #icon>
            <Icon
              name="material-symbols:refresh"
              :class="loading ? 'animate-spin' : ''"
            />
          </template>
        </NButton>
        <RouterLink to="/user/history">
          <NButton secondary round size="small">
            全部
            <Icon
              name="material-symbols:chevron-right"
              size="16"
              class="ml-0.5 inline-block align-middle"
            />
          </NButton>
        </RouterLink>
      </div>
    </div>

    <!-- 加载骨架 -->
    <div
      v-if="loading && !data.length"
      class="-mx-4 flex gap-2.5 overflow-hidden px-4 sm:mx-0 sm:px-0"
      aria-hidden="true"
    >
      <div
        v-for="n in 3"
        :key="n"
        class="grid w-80 shrink-0 select-none grid-cols-7 gap-x-3"
      >
        <div class="col-span-3">
          <div
            class="surface-placeholder aspect-w-16 aspect-h-9 w-full rounded-xs"
          ></div>
        </div>
        <div class="col-span-4 flex flex-col">
          <div class="surface-placeholder h-6 w-3/4 rounded-xs"></div>
          <div class="flex-1"></div>
          <div class="space-y-1">
            <div class="surface-placeholder h-3 w-2/3 rounded-xs"></div>
            <div class="surface-placeholder h-3 w-1/2 rounded-xs"></div>
            <div class="surface-placeholder h-3 w-3/5 rounded-xs"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- 正常数据 -->
    <div v-else-if="data.length" class="relative">
      <!-- 桌面端翻页按钮 -->
      <UserHistoryScrollButton
        v-if="!arrivedState.left"
        class="z-10 absolute -left-3 inset-y-0 hidden place-items-center sm:grid"
        direction="left"
        @click="() => scrollAction('left')"
      />
      <UserHistoryScrollButton
        v-if="!arrivedState.right"
        class="z-10 absolute -right-3 inset-y-0 hidden place-items-center sm:grid"
        direction="right"
        @click="() => scrollAction('right')"
      />
      <TransitionGroup name="fade">
        <div
          class="-mx-4 flex items-stretch gap-2.5 overflow-x-auto overflow-y-hidden px-4 pb-1 sm:mx-0 sm:px-0"
          ref="scroll"
        >
          <NPopover
            trigger="manual"
            class="animate-bounce"
            :show="justWatched && showPop && index == 0"
            v-for="(history, index) in data"
            :key="history.lastReportTime + '-' + index"
          >
            <template #trigger>
              <UserHistoryRecordCard :record="history" />
            </template>
            <Transition name="fade">
              <div>✨ 刚刚正在观看</div>
            </Transition>
          </NPopover>
        </div>
      </TransitionGroup>
    </div>

    <!-- 空状态 -->
    <div
      v-else
      class="surface-card bg-[#F4F5F7] py-8 dark:bg-zinc-800/80 rounded-card"
    >
      <NEmpty description="什么也没有看过" />
    </div>
  </section>
</template>

<script setup>
import { useScroll } from "@vueuse/core";

const data = ref([]);
const showPop = ref(true); // 刚打开界面 5s 内展示提示
const loading = ref(true);

let loadingTimer = null;
let popTimer = null;
let pollTimer = null;

buildPage();
async function buildPage() {
  clearTimeout(loadingTimer);
  clearTimeout(popTimer);
  data.value = [];
  loading.value = true;
  await getHistory();
  showPop.value = true;

  loadingTimer = setTimeout(() => {
    loadingTimer = null;
    loading.value = false;
  }, 300);
  popTimer = setTimeout(() => {
    popTimer = null;
    showPop.value = false;
  }, 5000);
}

// 横向滚动
const scroll = ref(null);
const { x, arrivedState } = useScroll(scroll, { behavior: "smooth" });
const scrollAction = (direction) => {
  if (direction == "right") {
    x.value = x.value + window.innerWidth * (5 / 7);
  } else if (direction == "left") {
    x.value = x.value - window.innerWidth * (5 / 7);
  }
};

async function getHistory(page, pageSize) {
  try {
    let request = await api.post("/v2/anime/history/my", {
      page,
      pageSize,
      withAnimeData: true,
      latestOnly: true,
    });

    if (request.data.code == 200) {
      data.value = request.data.data;
    }
  } catch (error) {
    // 获取失败时保持现状，由空态/旧列表兜底
  }
}

// 如果 1 分钟内有最新的历史记录, 此项为 true
const justWatched = computed(() => {
  if (data.value?.length > 0) {
    let lastWatchTime = new Date(data.value[0].lastReportTime);
    let now = new Date();
    let timeInterval = now.getTime() - lastWatchTime.getTime();
    if (timeInterval / 1000 <= 60) {
      return true;
    } else {
      return false;
    }
  }
});

pollTimer = setInterval(() => {
  if (justWatched.value) getHistory();
}, 8000);

onBeforeUnmount(() => {
  clearTimeout(loadingTimer);
  clearTimeout(popTimer);
  clearInterval(pollTimer);
});
</script>
