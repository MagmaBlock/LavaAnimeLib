<script setup lang="ts">
import { shouldShowMobileTabBar } from "~/utils/mobile-nav";

type PageWidth = "default" | "narrow" | "admin";
type PageBottom = "auto" | "plain" | "tabbar" | "dock" | "float";

const props = withDefaults(
  defineProps<{
    /** 宽度档位：default 1280 标准页 / narrow 960 窄阅读表单（均在右侧内容区水平对称居中） / admin 后台侧栏右内容区 */
    width?: PageWidth;
    /** 顶栏标题：传入字符串（含 "" 表示仅返回钮无标题）或提供 #trailing 时渲染顶栏；均不传则无顶栏（一级页/播放页） */
    title?: string;
    fallback?: string;
    back?: string;
    alwaysFallback?: boolean;
    showBack?: boolean;
    /** 底部留白模式：auto 按是否显示手机大胶囊自动判定（tabbar/plain）；dock 用于吸底操作条可见时 */
    bottom?: PageBottom;
  }>(),
  {
    width: "default",
    fallback: "/",
    alwaysFallback: false,
    showBack: true,
    bottom: "auto",
  },
);

const slots = useSlots();
const route = useRoute();

const hasTopNav = computed(() => props.title !== undefined || Boolean(slots.trailing));

const bottomClass = computed(() => {
  const mode =
    props.bottom === "auto"
      ? shouldShowMobileTabBar(route)
        ? "tabbar"
        : "plain"
      : props.bottom;
  return {
    tabbar: "page-pb-tabbar",
    plain: "page-pb-plain",
    dock: "page-pb-dock",
    float: "page-pb-float",
  }[mode];
});
</script>

<template>
  <!-- 根与 body 均用 div，不输出 main/section，避免与页面内部语义标签重复嵌套；自身不创建任何 NScrollbar -->
  <div
    class="page-shell w-full"
    :data-width="width"
    :data-has-nav="hasTopNav ? 'true' : 'false'"
  >
    <!-- 顶栏为 .page-shell 直接子级：App 窗口框架式铺满右侧内容区全宽，仅保留响应式 --page-px；渐变层 100% 全宽 -->
    <NavBarTopNav
      v-if="hasTopNav"
      :title="title ?? ''"
      :fallback="fallback"
      :back="back"
      :always-fallback="alwaysFallback"
      :show-back="showBack"
    >
      <template v-if="$slots.trailing" #trailing>
        <slot name="trailing" />
      </template>
    </NavBarTopNav>

    <!-- body 三层骨架：.page-pad 管左右 --page-px，.page-track + .page-measure 在右侧内容区水平对称居中；内容区不够宽时与顶栏左右边线 0px 齐平 -->
    <div class="page-pad page-body" :class="bottomClass">
      <div class="page-track">
        <div class="page-measure">
          <slot />
        </div>
      </div>
    </div>
  </div>
</template>