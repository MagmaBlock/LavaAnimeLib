<template>
  <div>
    <!-- 手机：仅一级页显示的底部悬浮大胶囊 -->
    <div
      v-if="showMobileTabBar"
      class="mobile-tabbar-dock pointer-events-none fixed inset-x-0 z-50 px-4 lg:hidden"
    >
      <div
        class="mobile-tabbar-pill pointer-events-auto relative mx-auto grid h-16 w-full max-w-[440px] select-none rounded-pill p-1.5"
        :class="isAdmin ? 'grid-cols-5' : 'grid-cols-4'"
      >
        <div
          aria-hidden="true"
          class="mobile-tabbar-indicator pointer-events-none absolute bottom-1.5 left-1.5 top-1.5 rounded-pill"
          :style="activePillStyle"
        ></div>
        <NavBarIcon
          v-for="tab in mobileTabs"
          :key="tab.name"
          :name="tab.name"
          :title="tab.title"
        >
          <Icon :name="tab.icon" />
        </NavBarIcon>
      </div>
    </div>
    <!-- 宽屏：左侧常驻导航栏 -->
    <div
      class="hidden lg:flex flex-col w-[84px] h-full py-10 bg-zinc-50 dark:bg-zinc-900"
    >
      <!-- Logo -->
      <div class="grid place-items-center mb-8">
        <NuxtLink to="/">
          <img
            src="/icon.svg"
            alt="Logo"
            class="w-10 h-10 rounded-control active:brightness-90 active:scale-95 transition"
          />
        </NuxtLink>
      </div>
      <!-- 按钮容器 -->
      <div
        class="flex-1 flex flex-col z-50 select-none overflow-x-hidden overflow-y-auto"
      >
        <NScrollbar>
          <div class="grid grid-cols-1 gap-y-2">
            <NavBarIcon name="index" title="主页">
              <Icon name="fluent:home-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="search-value" title="搜索">
              <Icon name="fluent:search-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="anime-index" title="索引">
              <Icon name="fluent:collections-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="airing-schedule" title="新番">
              <Icon name="fluent:calendar-ltr-24-regular" />
            </NavBarIcon>
            <NavBarIcon name="user" title="我的">
              <Icon name="fluent:library-24-regular" />
            </NavBarIcon>
            <NavBarIcon v-if="isAdmin" name="admin" title="后台">
              <Icon name="fluent:settings-24-regular" />
            </NavBarIcon>
          </div>
        </NScrollbar>
      </div>
      <!-- 底部按钮 -->
      <div class="grid place-items-center">
        <NavBarDarkModeBotton />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  computeActivePillStyle,
  computeActiveTabIndex,
  shouldShowMobileTabBar,
} from "~/utils/mobile-nav";

const route = useRoute();
const userStore = useUser();
const isAdmin = computed(() => !!userStore.userInfo?.data?.permission?.admin);

const baseTabs = [
  { name: "index", title: "主页", icon: "fluent:home-24-regular" },
  { name: "search-value", title: "搜索", icon: "fluent:search-24-regular" },
  { name: "anime-index", title: "索引", icon: "fluent:collections-24-regular" },
  { name: "user", title: "我的", icon: "fluent:library-24-regular" },
];

const mobileTabs = computed(() =>
  isAdmin.value
    ? [
        ...baseTabs,
        {
          name: "admin",
          title: "后台",
          icon: "fluent:settings-24-regular",
        },
      ]
    : baseTabs,
);

const showMobileTabBar = computed(() => shouldShowMobileTabBar(route));

const activePillStyle = computed(() => {
  const count = mobileTabs.value.length;
  const activeIndex = computeActiveTabIndex(
    mobileTabs.value.map((tab) => tab.name),
    route,
  );
  return computeActivePillStyle(activeIndex, count, 6);
});
</script>
