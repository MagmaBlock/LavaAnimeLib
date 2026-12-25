<template>
  <div class="app-viewport mx-auto flex max-w-[2560px]">
    <!-- 当前路由的界面；直接复用统一悬浮顶栏（无标题模式，仅保留同规格返回圆钮） -->
    <NScrollbar class="app-scroll-viewport app-viewport mx-auto w-full">
      <div class="app-viewport-min flex flex-col">
        <!-- 与 default layout + ContainerPage 同源的左侧栏偏移与容器约束，保证返回圆钮坐标全站一致，同时渐变层铺满视口宽度 -->
        <NavBarTopNav
          class="lg:pl-[84px]"
          title=""
          :fallback="authBackFallback"
          inner-class="container mx-auto px-6 md:px-8"
        />
        <div class="flex flex-1 items-center justify-center px-6 pb-16">
          <div class="max-w-md flex flex-col gap-4">
            <!-- 中间的框 -->
            <NuxtPage />
            <NCard title="本站目前仅登录可用且为邀请制">
              本站为个人开发，且并非盈利性质，在 2021
              年创立之初仅计划面向个人和朋友间使用。为避免公开访问造成的资源盗链和不可控，目前采用白名单制，注册需要邀请码。
              <br /><br />
              您可通过 QQ 群、Bangumi 站内私信等方式联系 Magma。
            </NCard>
            <NFlex>
              <NButton secondary class="backdrop-blur-lg backdrop-brightness-75">
                <a
                  href="https://unsplash.com/photos/brown-wooden-bench-near-train-rail-during-daytime-OW5F_DMfb0E"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  本期背景：Unsplash 上的 @kivvii
                </a>
              </NButton>
            </NFlex>
          </div>
        </div>
      </div>
    </NScrollbar>

    <!-- 背景图片和他的特效 -->
    <BackgroundProvider />
  </div>
</template>

<script setup lang="ts">
import { getAuthRouteFallback } from "~/utils/mobile-nav";

const background = useBackground();
const route = useRoute();
const authBackFallback = computed(() => getAuthRouteFallback(route));

background.setBackground("/login-background.jpg");

onUnmounted(() => {
  background.resetBackground();
});
</script>