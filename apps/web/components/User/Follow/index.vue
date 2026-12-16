<template>
  <section ref="myFollowRef" class="min-w-0">
    <!-- 分区标题 -->
    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="text-lg font-medium">我的追番</h2>
      <NButton
        secondary
        round
        size="small"
        :disabled="loading"
        aria-label="刷新我的追番"
        @click="refresh"
      >
        <template #icon>
          <Icon
            name="material-symbols:refresh"
            :class="loading ? 'animate-spin' : ''"
          />
        </template>
      </NButton>
    </div>

    <!-- 追番状态分段切换 -->
    <div
      class="mb-4 flex max-w-md items-center gap-1 rounded-xl bg-[#ECEEF1] p-1 dark:bg-zinc-800"
      role="tablist"
      aria-label="追番状态"
    >
      <button
        v-for="tab in tabs"
        :key="tab.value"
        type="button"
        role="tab"
        :aria-selected="seletedTab === tab.value"
        class="flex flex-1 select-none items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm transition sm:px-3"
        :class="
          seletedTab === tab.value
            ? 'bg-white font-medium text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
            : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200'
        "
        @click="seletedTab = tab.value"
      >
        <span>{{ tab.label }}</span>
        <span
          v-if="followTotals[tab.value] !== undefined"
          class="text-xs font-normal opacity-60"
        >
          ({{ followTotals[tab.value] }})
        </span>
      </button>
    </div>

    <div class="overflow-clip">
      <ContainerAnimeCard
        v-if="!fetchFailed"
        :animes="loading ? null : animeList"
        size="full"
        :loading="loading"
        surface
        :style="{
          transform: translateVar,
        }"
        class="transition-transform duration-500 ease-out"
      />
      <div
        v-else
        class="surface-card rounded-xl bg-[#F4F5F7] py-8 dark:bg-zinc-800/80"
      >
        <n-result
          class="my-0"
          status="404"
          title="获取失败"
          description="未能连接到人类所在的世界..."
        ></n-result>
      </div>
    </div>

    <div
      v-if="!fetchFailed && totalPages > 1"
      class="mt-5 flex justify-center"
    >
      <n-pagination
        v-model:page="page"
        :page-count="totalPages"
      />
    </div>
  </section>
</template>

<script setup>
import { refThrottled, useSwipe } from "@vueuse/core";

const tabs = [
  { value: 0, label: "想看" },
  { value: 1, label: "在看" },
  { value: 2, label: "看过" },
];

// 此组件根部第一个 DOM
const myFollowRef = ref(null);

// 计算每页的尺寸, 以此让分页在所有尺寸的设备上都是刚好满行
let pageSize = 6 * 3; // 六行, 每行三个
function calPageSize() {
  let width = window.innerWidth;
  if (width >= 640) pageSize = 5 * 4; // 五行, 每行四个
  if (width >= 768) pageSize = 4 * 5; // 四行, 每行五个
  if (width >= 1024) pageSize = 3 * 7; // 三行, 每行七个
  if (width >= 1280) pageSize = 3 * 8; // 三行, 每行八个
  if (width >= 1536) pageSize = 2 * 10; // 二行, 每行十个
}
calPageSize();

// StatusTab、分页相关数据
const seletedTab = ref(1);
const followTotals = ref({});
watch(seletedTab, () => {
  if (page.value !== 1) {
    page.value = 1;
  } else {
    getFollow(seletedTab.value, page.value);
  }
});

const page = ref(1);
const totalPages = computed(() => {
  return Math.ceil((followTotals.value[seletedTab.value] ?? 0) / pageSize);
});
watch(page, (newPage, oldPage) => {
  if (newPage !== oldPage) getFollow(seletedTab.value, newPage);
});

const loading = ref(false);

// 番剧相关数据
const thisFollowList = ref([]);
const animeList = ref([]);
const fetchFailed = ref(false);
let requestSeq = 0;

async function getFollow(status, page = 1) {
  const seq = ++requestSeq;
  loading.value = true;
  fetchFailed.value = false;
  try {
    let result = await api.post("/v2/anime/follow/list", {
      status: [status],
      page,
      pageSize,
    });
    if (seq !== requestSeq) return;
    if (result.data.code === 200) {
      thisFollowList.value = result.data.data;
    }
    if (Array.isArray(thisFollowList.value) && thisFollowList.value.length) {
      animeList.value = thisFollowList.value.map((follow) => {
        return follow.anime;
      });
    } else {
      animeList.value = [];
    }
  } catch (error) {
    if (seq !== requestSeq) return;
    fetchFailed.value = true;
  }
  setTimeout(() => {
    if (seq === requestSeq) loading.value = false;
  }, 300);
}

async function getFollowTotal() {
  try {
    let result = await api.get("/v2/anime/follow/total");
    if (result.data.code === 200) {
      followTotals.value = result.data.data;
    }
  } catch (error) {
    // 数量获取失败时保留旧值，不影响追番列表
  }
}

async function refresh() {
  getFollowTotal();
  getFollow(seletedTab.value, page.value);
}

// 监听滑动的相关 ref
const { isSwiping, direction, lengthX } = useSwipe(myFollowRef);
// translateX 的计算
const translateVar = refThrottled(
  computed(() => {
    if (isSwiping.value && ["left", "right"].includes(direction.value)) {
      return `translateX(${-lengthX.value}px)`;
    } else return "";
  }),
  50
);
// 监听滑动并翻页
watch(isSwiping, () => {
  // 滑动行为结束
  if (isSwiping.value == false) {
    if (["left", "right"].includes(direction.value)) {
      if (Math.abs(lengthX.value) >= 180) {
        // 从右往左滑
        if (direction.value == "left") {
          if (seletedTab.value == 2) seletedTab.value = 0;
          else seletedTab.value++;
        }
        // 从左往右滑
        if (direction.value == "right") {
          if (seletedTab.value == 0) seletedTab.value = 2;
          else seletedTab.value--;
        }
      }
    }
  }
});

// 启动组件
onMounted(() => {
  getFollowTotal();
  getFollow(seletedTab.value, page.value);
});
</script>
