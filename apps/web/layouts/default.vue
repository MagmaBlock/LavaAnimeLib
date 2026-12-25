<template>
  <div class="app-viewport mx-auto flex max-w-[2560px]">
    <!-- 导航栏 -->
    <NavBar class="app-viewport fixed z-50" />
    <!-- 当前路由的界面 -->
    <!-- 手机端: 自动添加底部 padding; 宽屏: 自动添加导航栏宽度的左 padding -->
    <NScrollbar ref="scrollbarRef" class="app-scroll-viewport app-viewport mx-auto">
      <div
        class="lg:pb-0 lg:pl-[84px]"
        :class="isPrimaryMobileRoute(route) ? 'mobile-pad-bottom-float' : 'mobile-pad-bottom-none'"
      >
        <NuxtPage />
      </div>
    </NScrollbar>

    <!-- 背景图片和他的特效 -->
    <BackgroundProvider />
  </div>
</template>

<script lang="ts" setup>
import { useThrottleFn } from "@vueuse/core";
import { getToken } from "~/utils/token";
import { isPrimaryMobileRoute } from "~/utils/mobile-nav";

// 以下内容用做前端防止未登录用户访问界面的情况
const router = useRouter();
const route = useRoute();
const userStore = useUser();

const scrollbarRef = ref<{ scrollTo: (...args: any[]) => void } | null>(null);

// 页面滚动容器为 NScrollbar 而非 window，同 layout 切换 pathname 时需显式回顶（仅改 query 如切集不回顶）
watch(
  () => route.path,
  () => {
    scrollbarRef.value?.scrollTo({ top: 0 });
  },
  { flush: "post" },
);

// 创建一个节流函数，1 秒内最多执行一次
const throttledGetUserInfo = useThrottleFn(() => {
  // 未登录时不请求 /v2/user/info，避免 401 触发全局拦截器把访客踢去登录页
  if (!getToken()) return;
  // 仅在尚未获取用户信息时请求
  if (Object.keys(userStore.userInfo).length === 0) {
    userStore.getUserInfo();
  }
}, 1000);

onMounted(() => {
  throttledGetUserInfo();

  watch(
    () => router.currentRoute.value.path,
    () => {
      throttledGetUserInfo();
    }
  );
});
</script>
