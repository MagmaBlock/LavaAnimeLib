<template>
  <ContainerPageMobileFull>
    <!-- 浏览器升级提示 -->
    <div
      v-if="notSupport"
      class="bg-orange-100 dark:bg-orange-950 p-4 text-xs lg:rounded-xs lg:mb-4 select-all"
    >
      当前浏览器内核 {{ ua.getEngine().name }}
      {{ ua.getEngine().version }} 过旧，界面样式和功能可能发生异常。<br />
      我们建议使用 2021 年后的浏览器内核. Chrome / Edge > 84, FireFox > 100,
      Safari > 15.6。番剧库最低保证在 Blink 71 能够显示出界面。
    </div>
    <!-- 新番时间表入口 -->
    <div class="px-4 pt-4 sm:mb-6 sm:px-0 sm:pt-0">
      <NuxtLink
        to="/airing-schedule"
        class="surface-control inline-flex items-center gap-1.5 rounded-control px-3 py-1.5 text-sm text-gray-600 transition active:scale-[0.98] dark:text-gray-300"
      >
        <Icon name="fluent:calendar-ltr-24-regular" width="16" height="16" />
        <span>新番时间表</span>
        <Icon
          name="fluent:chevron-right-24-regular"
          width="14"
          height="14"
          class="opacity-60"
        />
      </NuxtLink>
    </div>
    <!-- 主页 -->
    <HomeRecentUpdate />
    <HomeCollection />
  </ContainerPageMobileFull>
</template>

<script setup lang="ts">
useHead({ title: "首页" });

import uaParser from "ua-parser-js";

const ua = new uaParser();
const notSupport = ref(false);

if (
  ua.getEngine().name == "Blink" &&
  Number.parseInt(ua.getEngine().version ?? "0") < 84
) {
  notSupport.value = true;
}
</script>
