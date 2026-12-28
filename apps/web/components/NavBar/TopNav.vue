<template>
  <header
    class="nav-page-header pointer-events-none w-full select-none"
    :class="sticky ? 'sticky top-0 z-20' : 'relative z-20'"
  >
    <!-- 仅顶部向下平滑淡出的纯渐变层：容器本身全透明，不裁切、不铺整条背景模糊 -->
    <div aria-hidden="true" class="nav-page-header-fade"></div>
    <!-- 外层全宽 padding 与居中轨道，内行复用共享测量盒，水平边距由外层统一负责 -->
    <div class="page-pad">
      <div class="page-track">
        <div
          class="nav-page-header-row page-measure relative z-10 flex items-center gap-3"
        >
          <NavBarBackButton
            v-if="showBack"
            :fallback="fallback"
            :back="back"
            :always-fallback="alwaysFallback"
            variant="surface"
            @back="emits('back')"
          />
          <h1
            v-if="title"
            class="nav-page-title min-w-0 flex-1 truncate text-[18px] font-semibold leading-7 tracking-tight text-zinc-900 sm:text-[19px] lg:text-[20px] dark:text-zinc-50"
          >
            {{ title }}
          </h1>
          <div
            v-if="$slots.trailing"
            class="pointer-events-auto flex shrink-0 items-center gap-2"
          >
            <slot name="trailing"></slot>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    title?: string;
    fallback?: string;
    back?: string;
    alwaysFallback?: boolean;
    sticky?: boolean;
    /** 一级页顶栏（如管理后台）不展示二级页返回箭头，仅保留标题与右侧入口 */
    showBack?: boolean;
  }>(),
  {
    title: "",
    fallback: "/",
    back: undefined,
    alwaysFallback: false,
    sticky: true,
    showBack: true,
  },
);

const emits = defineEmits<{ back: [] }>();
</script>

<style scoped>
.nav-page-header {
  border-radius: inherit;
}

.nav-page-header-row {
  padding-top: calc(0.75rem + env(safe-area-inset-top, 0px));
  padding-bottom: 0.75rem;
}

@media (min-width: 1024px) {
  .nav-page-header-row {
    padding-top: 1rem;
    padding-bottom: 0.75rem;
  }
}
</style>