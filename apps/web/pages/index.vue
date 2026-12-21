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
    <!-- 新番投票入口：手机顶部内嵌，桌面右下角可关闭浮窗 -->
    <div class="mt-4 px-4 md:fixed md:bottom-6 md:right-6 md:z-40 md:mt-0 md:w-[400px] md:px-0">
      <VoteBannerCard
        variant="compact"
        placement="home"
        dismissible
        class="shadow-black/10 dark:shadow-black/50 md:shadow-xl"
      />
    </div>
    <!-- 首页智能黄金区：追番动态 / 全站近期更新 / 今日新番 -->
    <HomeFeed />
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