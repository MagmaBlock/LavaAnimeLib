<template>
  <div class="min-w-0">
    <!-- 加载失败且没有旧数据 -->
    <div
      v-if="error && !loading && !data.length"
      class="surface-card flex flex-col items-start justify-between gap-3 rounded-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/80 sm:flex-row sm:items-center"
    >
      <div class="min-w-0">
        <div class="text-sm font-medium">近期更新暂时加载失败</div>
        <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          可能是网络波动，可以点击重试。
        </div>
      </div>
      <button
        type="button"
        class="surface-control shrink-0 rounded-control px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400"
        @click="emit('retry')"
      >
        重试
      </button>
    </div>

    <!-- 近期暂无更新 -->
    <div
      v-else-if="!loading && !data.length"
      class="surface-card rounded-card bg-[#F4F5F7] px-4 py-6 text-center text-xs text-gray-500 dark:bg-zinc-800/80 dark:text-gray-400"
    >
      近期暂无更新
    </div>

    <template v-else>
      <!-- 更新卡片：手机横向滑动；桌面网格默认只露出 3 行 -->
      <div
        class="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:snap-none md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 md:gap-4 md:overflow-visible md:px-0 md:pb-0 [&::-webkit-scrollbar]:hidden"
      >
        <!-- 加载骨架 -->
        <template v-if="loading">
          <NSkeleton
            v-for="a in skeletonCount"
            :key="a"
            class="h-[316px] w-[156px] shrink-0 snap-start rounded-card md:h-40 md:w-auto"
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
            class="surface-card flex h-full flex-col gap-2 rounded-card bg-[#F4F5F7] p-2 transition hover:bg-[#ECEEF1] dark:bg-zinc-800/80 dark:hover:bg-zinc-800 md:grid md:grid-cols-3"
          >
            <!-- 海报：独立圆角，四角一致；统一走 UniLazyImage 限流队列 -->
            <div
              v-if="record.anime?.images?.poster"
              class="surface-placeholder relative aspect-w-2 aspect-h-3 overflow-hidden rounded-control dark:bg-zinc-700"
            >
              <div class="absolute inset-0">
                <UniLazyImage
                  :src="record.anime?.images?.poster"
                  :alt="record.anime?.title ?? ''"
                />
              </div>
            </div>
            <div
              v-else
              class="surface-placeholder relative aspect-w-2 aspect-h-3 overflow-hidden rounded-control dark:bg-zinc-700 md:hidden"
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

              <!-- 手机端集数：放在海报下方的文字区，避免遮挡海报 -->
              <div
                v-if="record.parseResult?.episode"
                class="mt-0.5 text-xs font-medium text-blue-600 md:hidden dark:text-blue-400"
              >
                第 {{ record.parseResult?.episode }} 话
              </div>

              <!-- 手机端信息：字幕组 + 时间 -->
              <div
                class="mt-auto flex items-center justify-between gap-2 text-xs opacity-70 md:hidden"
              >
                <div class="flex min-w-0 items-center gap-1">
                  <NIcon v-if="record.parseResult?.groups?.length">
                    <Icon name="material-symbols:group" />
                  </NIcon>
                  <span class="truncate">
                    <template v-if="record.parseResult?.groups?.length">
                      <template v-for="group in record.parseResult?.groups">
                        {{ group.result }}
                      </template>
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
          class="surface-control cursor-pointer rounded-control px-10 py-1.5 text-sm text-gray-600 transition-colors active:scale-[0.99] dark:text-zinc-300"
          @click="showAll = !showAll"
        >
          {{ showAll ? "收起" : `展开全部 ${data.length} 条更新` }}
        </button>
      </div>
    </template>
  </div>
</template>

<script setup>
import moment from "moment";
import { useMediaQuery } from "@vueuse/core";
import "moment/dist/locale/zh-cn";

const props = defineProps({
  data: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: Boolean, default: false },
});
const emit = defineEmits(["retry"]);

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
  if (isMobile.value) return props.data;
  return showAll.value
    ? props.data
    : props.data.slice(0, desktopLimit.value);
});

const getTimeInfo = (dateTime) => {
  return moment(dateTime).locale("zh-cn").calendar();
};

watch(
  () => props.loading,
  (loading) => {
    if (loading) showAll.value = false;
  }
);
watch(
  () => props.data,
  () => {
    showAll.value = false;
  }
);
</script>