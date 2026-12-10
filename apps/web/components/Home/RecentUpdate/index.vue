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

    <!-- 更新卡片：手机横向滑动；桌面网格默认只露出 3 行 -->
    <div
      class="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:snap-none md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 md:gap-4 md:overflow-visible md:px-0 md:pb-0 [&::-webkit-scrollbar]:hidden"
    >
      <!-- 加载骨架 -->
      <template v-if="loading">
        <NSkeleton
          v-for="a in skeletonCount"
          :key="a"
          class="h-[290px] w-[156px] shrink-0 snap-start rounded-xl md:h-40 md:w-auto"
        />
      </template>

      <!-- 每个更新卡片 -->
      <NuxtLink
        v-else
        v-for="record in visibleData"
        :key="record.id"
        :class="[
          'w-[156px] shrink-0 snap-start md:w-auto',
          record.animeID ? '' : 'cursor-not-allowed',
        ]"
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
          class="flex h-full flex-col gap-2 rounded-xl bg-white p-2 transition-colors hover:bg-zinc-100 dark:bg-zinc-800/80 dark:hover:bg-zinc-800 md:grid md:grid-cols-3"
        >
          <!-- 海报：独立圆角，四角一致 -->
          <div
            v-if="record.anime?.images?.poster"
            class="relative aspect-w-2 aspect-h-3 overflow-hidden rounded-lg bg-gray-100 dark:bg-zinc-700"
          >
            <img
              :src="record.anime?.images?.poster"
              class="absolute inset-0 h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
            <!-- 手机端集数角标 -->
            <span
              v-if="record.parseResult?.episode"
              class="absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white md:hidden"
            >
              第 {{ record.parseResult?.episode }} 话
            </span>
          </div>
          <div
            v-else
            class="relative aspect-w-2 aspect-h-3 overflow-hidden rounded-lg bg-gray-100 dark:bg-zinc-700 md:hidden"
          >
            <Icon
              name="material-symbols:movie"
              class="absolute inset-0 m-auto text-3xl opacity-30"
            />
          </div>

          <!-- 右侧信息 -->
          <div
            :class="
              record.anime?.images?.poster ? 'md:col-span-2' : 'md:col-span-3'
            "
            class="flex min-w-0 flex-1 flex-col px-0.5 md:justify-between md:px-1 md:py-0.5"
          >
            <!-- title -->
            <div class="min-h-10 min-w-0 text-sm font-medium leading-5 md:text-base">
              <!-- 正常标题 -->
              <NEllipsis :line-clamp="2" v-if="record.anime">
                {{ record.anime.title }}
              </NEllipsis>
              <!-- 无 anime 标题 (文件夹名) -->
              <NEllipsis :line-clamp="2" v-else>
                {{ record.index?.split("/")?.[2] }}
              </NEllipsis>
            </div>

            <!-- 手机端信息：字幕组 + 时间；无海报时补集数 -->
            <div
              class="mt-auto flex items-center justify-between gap-2 text-xs opacity-70 md:hidden"
            >
              <div class="flex min-w-0 items-center gap-1">
                <NIcon v-if="record.parseResult?.groups?.length">
                  <Icon name="material-symbols:group" />
                </NIcon>
                <NIcon
                  v-else-if="
                    !record.anime?.images?.poster &&
                    record.parseResult?.episode
                  "
                >
                  <Icon name="material-symbols:stack" />
                </NIcon>
                <span class="truncate">
                  <template v-if="record.parseResult?.groups?.length">
                    <template v-for="group in record.parseResult?.groups">
                      {{ group.result }}
                    </template>
                  </template>
                  <template
                    v-else-if="
                      !record.anime?.images?.poster &&
                      record.parseResult?.episode
                    "
                  >
                    第 {{ record.parseResult?.episode }} 话
                  </template>
                </span>
              </div>
              <span class="shrink-0">
                {{ getTimeInfo(record.uploadTime) }}
              </span>
            </div>

            <!-- 桌面端信息 -->
            <div class="hidden space-y-0.5 md:block">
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

              <!-- index -->
              <div class="flex place-items-center gap-1 text-xs opacity-75">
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

    <!-- 桌面端默认 3 行，其余按需展开 -->
    <div
      v-if="!loading && !isMobile && data.length > desktopLimit"
      class="mt-4 hidden justify-center md:flex"
    >
      <button
        type="button"
        class="cursor-pointer rounded bg-gray-100 px-10 py-1 text-sm text-gray-600 transition-colors hover:bg-gray-200 active:bg-gray-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:active:bg-zinc-600"
        @click="showAll = !showAll"
      >
        {{ showAll ? "收起" : `展开全部 ${data.length} 条更新` }}
      </button>
    </div>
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

const isMobile = useMediaQuery("(max-width: 767px)");
const isWide = useMediaQuery("(min-width: 1280px)");
const isLg = useMediaQuery("(min-width: 1024px)");

// 电脑端按当前列数保持 3 行，不把整屏都交给最近更新
const desktopLimit = computed(() => (isWide.value ? 12 : isLg.value ? 9 : 6));
const skeletonCount = computed(() =>
  isMobile.value ? 6 : desktopLimit.value
);

const visibleData = computed(() => {
  if (isMobile.value) return data.value;
  return showAll.value ? data.value : data.value.slice(0, desktopLimit.value);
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
