<script>
import { getDefaultIndexTab } from "~/utils/anime-index-default";

export default {
  data() {
    return {
      searchValue: "",
      selectedTab: getDefaultIndexTab(),
      tabs: { year: [], type: [] },
      animes: null,
      loading: {
        year: true,
        type: true,
      },
      justOpen: true,
    };
  },
  methods: {
    async getIndex() {
      let index = (await api("/v2/index/info")).data;
      if (index.code == 200) index = index.data;
      else throw new Error("索引获取失败");
      this.tabs = index;
      this.loading.year = false; // 动画
      this.loading.type = false;
    },
    async onTagClick(tagName, type) {
      if (this.selectedTab[type] == tagName) {
        // 点击的标签已经被选择
        if (this.isGoingEmpty()) return; // 当筛选条件已剩最后一个，禁止继续取消
        else this.selectedTab[type] = ""; // 取消当前筛选条件
      } else {
        // 点击的标签未被选择
        this.selectedTab[type] = tagName; // 将其选择
      }
      await this.queryIndex();
    },
    async queryIndex() {
      this.animes = null; // 移除数据，进入空状态
      let animeList = (
        await api.post("/v2/index/query", this.selectedTab)
      ).data.data;
      await new Promise((resolve) => {
        setTimeout(() => {
          resolve();
        }, 200);
      }); // 慢一点切换以便展示动画
      this.animes = animeList; // 更新列表，同时解除空状态
    },
    // 判断是否仅剩一个选择项
    isGoingEmpty() {
      let trueKeys = 0; // 仍然激活的条件类型
      Object.keys(this.selectedTab).forEach((keyName) => {
        // 遍历每个可选项
        if (this.selectedTab[keyName]) trueKeys++;
      });
      return trueKeys <= 1;
    },
    // 从 sessionStorage 读取上次访问
    getSessionCache() {
      let cache = JSON.parse(sessionStorage.getItem("IndexSelectedTab"));
      if (cache) this.selectedTab = cache;
    },
  },
  watch: {
    selectedTab: {
      handler() {
        sessionStorage.setItem(
          "IndexSelectedTab",
          JSON.stringify(this.selectedTab)
        );
      },
      deep: true,
    },
  },
  async mounted() {
    useHead({ title: "番剧索引" });

    this.getSessionCache();
    this.getIndex();
    this.queryIndex();
  },
};
</script>

<template>
  <ContainerPage>
    <ContainerPageLeftMenuRightContent class="index-vote-layout">
      <!-- 选项本体部分，将粘连屏幕 -->
      <template #left>
        <div>
          <!-- 快速搜索框 -->
          <SearchBar
            v-model:search="searchValue"
            @search="
              (value) =>
                $router.push({ name: 'search-value', params: { value } })
            "
          />
          <!-- 标题 -->
          <NH3 class="my-4">番剧索引</NH3>
          <NH4 class="hidden lg:inline">按年份</NH4>
          <!-- 年份部分 -->
          <NSpin :show="loading.year" class="my-4">
            <!-- 年份内容 -->
            <NSpace :size="8">
              <IndexSelectButton
                v-if="!loading.year"
                v-for="yearName in tabs.year"
                :active="selectedTab.year == yearName"
                @click="onTagClick(yearName, 'year')"
              >
                {{ yearName }}
              </IndexSelectButton>
            </NSpace>
            <!-- 年份骨架屏 -->
            <NSpace :size="8">
              <IndexSelectButton
                class="animate-pulse text-white/0"
                v-if="loading.year"
                v-for="a in 25"
              >
                2077年
              </IndexSelectButton>
            </NSpace>
          </NSpin>
          <NDivider class="hidden lg:block" />
          <!-- 分类部分 -->
          <NH4 class="hidden lg:inline">季度、类型</NH4>
          <NSpin :show="loading.type" class="my-4">
            <!-- 分类骨架屏 -->
            <NSpace :size="8">
              <IndexSelectButton
                class="animate-pulse text-white/0"
                v-if="loading.type"
                v-for="a in 9"
              >
                2077月
              </IndexSelectButton>
            </NSpace>
            <!-- 分类内容 -->
            <NSpace :size="8">
              <IndexSelectButton
                v-if="!loading.type"
                v-for="typeName in tabs.type"
                :active="selectedTab.type == typeName"
                @click="onTagClick(typeName, 'type')"
              >
                {{ typeName }}
              </IndexSelectButton>
            </NSpace>
          </NSpin>
        </div>
        <VoteBannerCard
          variant="hero"
          placement="index"
          class="mt-4 w-full max-w-[400px]"
        />
      </template>
      <!-- 番剧栅格部分 -->
      <template #right>
        <ContainerAnimeCard :animes="this.animes" size="large" />
      </template>
      <!-- 扩展页尾 -->
      <template #foot>
        <IndexActivityCard />
      </template>
    </ContainerPageLeftMenuRightContent>
  </ContainerPage>
</template>

<style>
@media (min-width: 1024px) {
  .index-vote-layout {
    grid-template-columns: 400px minmax(0, 1fr) !important;
  }

  .index-vote-layout > div:first-child,
  .index-vote-layout > div:nth-child(2) {
    grid-column: span 1 / span 1 !important;
  }
}
</style>
