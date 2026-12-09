<template>
  <ThemeProvider>
    <NaiveUIProvider>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
      <VideoTogetherProvider />
    </NaiveUIProvider>
  </ThemeProvider>
</template>

<script setup lang="ts">
import { DEFAULT_SITE_INFO, normalizeSiteInfo } from "~/utils/site-info";

// 站点名与描述来自 settings，读取前先使用原硬编码值，保证无设置时与改动前一致。
const siteInfo = ref({ ...DEFAULT_SITE_INFO });
const runtimeConfig = useRuntimeConfig();

useHead({
  titleTemplate: (titleChunk) => {
    return titleChunk
      ? `${titleChunk} - ${siteInfo.value.name}`
      : siteInfo.value.name;
  },
  meta: [
    {
      name: "description",
      content: computed(() => siteInfo.value.description),
    },
  ],
});

onMounted(async () => {
  try {
    const response = await $fetch<{ data?: unknown }>(
      "/v2/site/setting/get",
      {
        baseURL: runtimeConfig.public.apiBaseUrl || undefined,
        query: { key: "siteInfo" },
      },
    );
    siteInfo.value = normalizeSiteInfo(response.data);
  } catch {
    // 读取失败时保留缺省站点信息。
  }
});

import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import updateLocale from "dayjs/plugin/updateLocale";

dayjs.locale("zh-cn");
dayjs.extend(updateLocale);
dayjs.updateLocale("zh-cn", {
  calendar: {
    lastDay: "[昨天] HH:mm",
    sameDay: "[今天] HH:mm",
    nextDay: "[明天] HH:mm",
    lastWeek: "[上周]dd HH:mm",
    nextWeek: "[下周]dd HH:mm",
    sameElse: "YYYY-MM-DD HH:mm",
  },
});

usePageLifeCycle().setPageMount();
window.addEventListener("click", () => {
  usePageLifeCycle().addClickCount();
});
</script>
