<template>
  <div class="w-full self-center">
    <NuxtLink
      :to="target"
      :replace="replaceHistory"
      :aria-current="isActive ? 'page' : undefined"
      draggable="false"
      class="block text-center duration-200"
    >
      <div :class="innerClass">
        <div
          class="grid place-items-center text-[22px] leading-none lg:my-1 lg:text-[28px] lg:leading-normal"
        >
          <slot></slot>
        </div>
        <div
          class="mt-1 whitespace-nowrap text-[10px] leading-none lg:mt-0 lg:text-xs lg:leading-normal"
        >
          {{ title }}
        </div>
      </div>
    </NuxtLink>
  </div>
</template>

<script setup lang="ts">
import { isNavItemActive, resolveNavigationMode } from "~/utils/mobile-nav";

const route = useRoute();

const props = withDefaults(
  defineProps<{
    title?: string;
    name?: string;
    /** 拖动底栏时由父级传入实时悬停高亮；null 表示跟随当前路由激活态 */
    highlighted?: boolean | null;
  }>(),
  {
    title: "图标",
    name: "index",
    highlighted: null,
  },
);

const isActive = computed(() => isNavItemActive(props.name, route));
const isHighlighted = computed(() => props.highlighted ?? isActive.value);

const target = computed(() => ({ name: props.name }));

// 一级底栏互切用 replace；一级页 → 后台属于进入二级页，仍用 push
const replaceHistory = computed(
  () =>
    resolveNavigationMode(route, { name: props.name, path: "" }) === "replace",
);

const innerClass = computed(() => [
  "mobile-tab-item flex h-[52px] flex-col items-center justify-center rounded-pill lg:mx-2 lg:h-auto lg:rounded-control lg:py-2 lg:hover:bg-zinc-200 lg:dark:hover:bg-zinc-800",
  isHighlighted.value
    ? "text-zinc-900 dark:text-white lg:text-blue-600 lg:dark:text-blue-500"
    : "text-zinc-500 dark:text-zinc-400",
]);
</script>