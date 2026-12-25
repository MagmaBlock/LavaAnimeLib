<template>
  <div class="w-full self-center">
    <NuxtLink
      :to="{ name }"
      :aria-current="isActive ? 'page' : undefined"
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
import { isNavItemActive } from "~/utils/mobile-nav";

const route = useRoute();

const props = withDefaults(
  defineProps<{
    title?: string;
    name?: string;
  }>(),
  {
    title: "图标",
    name: "index",
  },
);

const isActive = computed(() => isNavItemActive(props.name, route));

const innerClass = computed(() => [
  "mobile-tab-item flex h-[52px] flex-col items-center justify-center rounded-pill lg:mx-2 lg:h-auto lg:rounded-control lg:py-2 lg:hover:bg-zinc-200 lg:dark:hover:bg-zinc-800",
  isActive.value
    ? "text-zinc-900 dark:text-white lg:text-blue-600 lg:dark:text-blue-500"
    : "text-zinc-500 dark:text-zinc-400",
]);
</script>
