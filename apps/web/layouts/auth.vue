<template>
  <div class="app-viewport mx-auto flex max-w-[2560px]">
    <!-- 当前路由的界面；直接复用统一悬浮顶栏（无标题模式，仅保留同规格返回圆钮） -->
    <NScrollbar class="app-scroll-viewport app-viewport mx-auto w-full">
      <div
        class="page-shell app-viewport-min flex flex-col"
        data-width="auth"
        data-has-nav="true"
      >
        <!-- 单层全宽 TopNav：无假左轨、无 container；内行与下方卡片列共用同一个 448px 居中 .page-measure -->
        <NavBarTopNav title="" :fallback="authBackFallback" />

        <!-- 垂直居中与容器宽度解耦：外层 flex 居中只管高度，内层骨架管宽度 -->
        <div class="auth-body-center flex flex-1 items-center justify-center">
          <div class="page-pad auth-pad">
            <div class="page-track">
              <div class="page-measure flex w-full flex-col gap-4">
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

<style scoped>
.auth-pad {
  padding-bottom: 4rem; /* 与原 pb-16 视觉重心一致 */
}
</style>