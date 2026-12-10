<template>
  <div v-for="(collection, index) in collections" :key="collection.id ?? index">
    <section
      v-if="index < showIndex"
      class="mt-10 px-4 text-gray-900 sm:px-0 dark:text-gray-100"
    >
      <!-- 合集标题：直接作为页面文字，不再套卡片 -->
      <div class="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 class="text-lg font-medium">
          {{ collection.title }}
        </h2>
        <span
          v-if="collection.subtitle"
          class="text-sm opacity-50 sm:text-base"
        >
          {{ collection.subtitle }}
        </span>
      </div>

      <!-- 分组：标题 + 番剧卡片，去掉外层灰底卡片 -->
      <div class="space-y-5">
        <div v-for="content in collection.content" :key="content.title">
          <h3 class="mb-2 text-sm font-medium opacity-60 md:text-base">
            {{ content.title }}
          </h3>
          <HomeCollectionCards :ids="content.anime" size="home" />
        </div>
      </div>
    </section>
    <UniListShowMore v-else-if="index == showIndex" :onSee="showAdd" />
  </div>
</template>

<script setup>
import {
  DEFAULT_HOME_COLLECTIONS,
  normalizeHomeCollections,
} from "~/utils/home-collections";

const showIndex = ref(1);

const showAdd = () => {
  showIndex.value = showIndex.value + 1;
};

// 数据库没有 homeCollections 设置时使用代码里的缺省值，首页保持原样。
const collections = ref(DEFAULT_HOME_COLLECTIONS);

onMounted(async () => {
  try {
    const response = await api.get("/v2/site/setting/get", {
      params: { key: "homeCollections" },
      noCatch: true,
    });
    const data = normalizeHomeCollections(response.data?.data);
    if (data !== null) collections.value = data;
  } catch {
    // 读取失败时保留缺省内容，首页不依赖该设置。
  }
});
</script>
