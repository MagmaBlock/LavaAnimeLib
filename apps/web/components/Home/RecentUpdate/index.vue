<template>
  <section class="px-4 pt-4 text-gray-900 sm:px-0 sm:pt-0 dark:text-gray-100">
    <!-- 区块标题 -->
    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="text-lg font-medium">近期更新</h2>
      <NFlex
        class="cursor-pointer select-none"
        align="center"
        @click="ignoreDuplicate = !ignoreDuplicate"
      >
        <NSwitch :value="ignoreDuplicate" />
        <span class="text-sm opacity-80">忽略重复集数</span>
      </NFlex>
    </div>

    <!-- 更新卡片 -->
    <div
      class="grid grid-cols-1 gap-1.5 md:grid-cols-2 md:gap-4 lg:grid-cols-3 xl:grid-cols-4"
    >
      <!-- 加载骨架 -->
      <template v-if="loading">
        <NSkeleton
          v-for="a in skeletonCount"
          :key="a"
          class="h-[92px] w-full rounded-lg md:h-52"
        />
      </template>

      <!-- 每个更新卡片 -->
      <NuxtLink
        v-else
        v-for="record in visibleData"
        :key="record.id"
        :class="record.animeID ? '' : 'cursor-not-allowed'"
        :to="
          record.animeID
            ? {
                name: 'anime-la',
                params: { la: record.animeID },
                query: { episode: record.parseResult?.episode },
              }
            : {}
        "
      >
        <div
          class="flex min-h-[92px] overflow-hidden rounded-lg bg-white transition-colors hover:bg-zinc-100 dark:bg-zinc-800/80 dark:hover:bg-zinc-800 md:grid md:min-h-0 md:grid-cols-3 md:rounded-md"
        >
          <!-- 图片 -->
          <div
            v-if="record.anime?.images?.poster"
            class="relative w-[58px] shrink-0 overflow-hidden bg-gray-100 dark:bg-zinc-700 md:aspect-w-2 md:aspect-h-3 md:w-full md:bg-transparent"
          >
            <img
              :src="record.anime?.images?.poster"
              class="h-full w-full object-cover md:absolute md:inset-0"
              loading="lazy"
              decoding="async"
            />
          </div>
          <!-- 右侧信息 -->
          <div
            :class="
              record.anime?.images?.poster ? 'md:col-span-2' : 'md:col-span-3'
            "
            class="flex min-w-0 flex-1 flex-col justify-between gap-1 px-2.5 py-2 md:h-full md:px-3 md:pt-1.5 md:pb-2"
          >
            <!-- title -->
            <div class="min-w-0 text-sm leading-5 md:text-base">
              <!-- 正常标题 -->
              <NEllipsis :line-clamp="2" v-if="record.anime">
                {{ record.anime.title }}
              </NEllipsis>
              <!-- 无 anime 标题 (文件夹名) -->
              <NEllipsis :line-clamp="2" v-else>
                {{ record.index?.split("/")?.[2] }}
              </NEllipsis>
            </div>

            <div class="space-y-0.5">
              <!-- episode -->
              <div
                v-if="record.parseResult?.episode"
                class="flex place-items-center gap-1 text-xs opacity-75"
              >
                <NIcon>
                  <Icon name="material-symbols:stack" />
                </NIcon>
                第 {{ record.parseResult?.episode }} 话
              </div>

              <!-- index (桌面端保留年份信息) -->
              <div
                class="hidden place-items-center gap-1 text-xs opacity-75 md:flex"
              >
                <Icon name="material-symbols:calendar-month" />
                <div v-if="record.anime">
                  {{ record.anime.index.year }}{{ record.anime.index.type }}
                </div>
                <div v-else>
                  {{ record.index?.split("/")?.[0]
                  }}{{ record.index?.split("/")?.[1] }}
                </div>
              </div>

              <!-- groups -->
              <div
                v-if="record.parseResult?.groups?.length"
                class="flex place-items-center gap-1 text-xs opacity-75"
              >
                <NIcon>
                  <Icon name="material-symbols:group" />
                </NIcon>
                <div class="truncate">
                  <template v-for="group in record.parseResult?.groups">
                    {{ group.result }}
                  </template>
                </div>
              </div>

              <!-- time -->
              <div class="flex place-items-center gap-1 text-xs opacity-75">
                <Icon name="material-symbols:schedule" />
                <span>{{ getTimeInfo(record.uploadTime) }}</span>
              </div>
            </div>
          </div>
        </div>
      </NuxtLink>
    </div>

    <!-- 手机端默认只展示前几条，其余按需展开 -->
    <button
      v-if="!loading && isMobile && data.length > mobileLimit"
      type="button"
      class="mt-2 flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg bg-gray-100 py-2 text-sm text-gray-600 transition-colors hover:bg-gray-200 active:bg-gray-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:active:bg-zinc-600"
      @click="showAll = !showAll"
    >
      {{ showAll ? "收起" : `展开全部 ${data.length} 条更新` }}
      <Icon
        :name="
          showAll
            ? 'material-symbols:keyboard-arrow-up'
            : 'material-symbols:keyboard-arrow-down'
        "
      />
    </button>
  </section>
</template>

<script setup>
import moment from "moment";
import { useMediaQuery } from "@vueuse/core";
import "moment/dist/locale/zh-cn";

const message = useMessage();

const data = ref([]);
const ignoreDuplicate = ref(true);
const loading = ref(true);
const showAll = ref(false);

// 手机端只露出少量更新，避免一打开就要翻好几屏
const mobileLimit = 6;
const isMobile = useMediaQuery("(max-width: 767px)");
const skeletonCount = computed(() => (isMobile.value ? 6 : 12));

const visibleData = computed(() => {
  if (isMobile.value && !showAll.value) return data.value.slice(0, mobileLimit);
  return data.value;
});

const getTimeInfo = (dateTime) => {
  return moment(dateTime).locale("zh-cn").calendar();
};

getRecentUpdates();

watch(ignoreDuplicate, () => {
  getRecentUpdates();
});

async function getRecentUpdates() {
  loading.value = true;
  showAll.value = false;
  try {
    let result = await api.get("/v2/anime/recent-update/get", {
      params: {
        take: 36,
        ignoreDuplicate: ignoreDuplicate.value,
      },
    });

    if (result.data.code === 200) {
      data.value = result.data.data;
    }
  } catch (error) {
    message.error("获取近期更新列表失败");
    console.error(error);
  }
  loading.value = false;
}
</script>
