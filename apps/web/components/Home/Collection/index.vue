<template>
  <div v-for="(collection, index) in collections" class="px-6 sm:px-0">
    <div v-if="index < showIndex">
      <!-- 大标题块 -->
      <div class="flex my-4">
        <div class="flex-wrap">
          <span class="whitespace-nowrap text-lg mr-2 font-medium">
            {{ collection.title }}
          </span>
          <span class="whitespace-nowrap text-sm sm:text-base opacity-50">
            {{ collection.subtitle }}
          </span>
        </div>
      </div>
      <!-- 内容总块 -->
      <div class="grid lg:grid-cols-1 gap-2">
        <!-- 单内容块 -->
        <div
          v-for="content in collection.content"
          class="bg-gray-50 dark:bg-zinc-800 rounded-md px-4 lg:px-6 py-3"
        >
          <!-- 小标题 -->
          <div class="opacity-60 md:text-base font-medium mb-2">
            {{ content.title }}
          </div>
          <HomeCollectionCards
            :ids="content.anime"
            class="flex flex-shrink-0"
          />
        </div>
      </div>
    </div>
    <UniListShowMore v-else v-if="index == showIndex" :onSee="showAdd" />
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
