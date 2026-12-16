<template>
  <RouterLink
    :to="{
      name: 'anime-la',
      params: { la: record.animeID },
      query: { episode: record.episode ?? undefined },
    }"
    class="surface-card block w-[288px] shrink-0 select-none rounded-xl bg-[#F4F5F7] p-2.5 transition hover:bg-[#ECEEF1] active:scale-[0.98] dark:bg-zinc-800/80 dark:hover:bg-zinc-800 sm:w-[320px]"
  >
    <div class="flex items-center gap-3">
      <!-- 封面与进度 -->
      <div class="relative w-[112px] shrink-0 overflow-hidden rounded-lg sm:w-[120px]">
        <div class="aspect-w-16 aspect-h-9">
          <img
            v-if="record?.animeData?.images?.poster"
            :src="record?.animeData?.images?.poster"
            class="absolute h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            alt="记录封面"
          />
          <div
            v-else
            class="surface-placeholder absolute h-full w-full dark:bg-zinc-700"
          ></div>
        </div>
        <div
          class="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/75 px-2 pb-1.5 pt-4 text-white"
          v-if="getPercent"
        >
          <!-- 观看进度条 -->
          <div class="mb-1 text-right text-[10px] font-semibold leading-none">
            {{ getMins(record?.currentTime) }} /
            {{ getMins(record?.totalTime) }}
          </div>
          <div class="relative h-[3px] overflow-hidden rounded bg-white/40">
            <div
              class="absolute inset-y-0 left-0 rounded bg-white/90"
              :style="{ width: getPercent + '%' }"
            ></div>
          </div>
        </div>
      </div>
      <!-- 右侧信息 -->
      <div class="flex min-w-0 flex-1 flex-col self-stretch py-0.5">
        <div class="truncate text-sm font-medium">
          {{ record?.animeData?.title }}
        </div>
        <!-- Flex 空白占位 -->
        <div class="flex-1"></div>
        <div class="space-y-0.5 text-xs text-gray-500 dark:text-gray-400">
          <div class="flex items-center gap-1 text-gray-600 dark:text-gray-300">
            <Icon
              name="material-symbols:play-circle-outline"
              size="13"
              class="shrink-0 opacity-70"
            />
            <span class="truncate">
              {{ record.episode ? `看到第 ${record.episode} 话` : "看到" }}
              <span
                v-if="record?.currentTime && record?.totalTime"
                class="font-medium text-blue-600 dark:text-blue-400"
              >
                {{ getPercent }}%
              </span>
            </span>
          </div>
          <div
            v-if="record.watchMethod !== 'WebPlayer'"
            class="truncate pl-[17px]"
          >
            通过 {{ record.watchMethod }}
          </div>
          <div class="truncate pl-[17px]">{{ getTimeInfo }}</div>
        </div>
      </div>
    </div>
  </RouterLink>
</template>

<script setup>
import moment from "moment";
import "moment/dist/locale/zh-cn";

const props = defineProps({
  record: {
    type: Object,
  },
});
const { record } = toRefs(props);

const getPercent = computed(() => {
  if (!record.value.currentTime || !record.value.totalTime) return null;
  return Math.round((record.value.currentTime / record.value.totalTime) * 100);
});

/**
 * 根据秒计算分秒
 * @param {Number} seconds
 * @returns {String}
 */
const getMins = (seconds) => {
  const min = Math.floor(seconds / 60);
  const sec = ~~(seconds % 60);
  const pad = (number) => {
    return number.toString().padStart(2, "0");
  };
  return `${pad(min)}:${pad(sec)}`;
};

const getTimeInfo = computed(() => {
  return moment(record.value.lastReportTime).locale("zh-cn").calendar();
});
</script>
