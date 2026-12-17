<template>
  <div class="select-none" :class="[...activeColorClass, isRounded]">
    <slot></slot>
  </div>
</template>

<script setup lang="ts">
const props = defineProps({
  active: {
    type: Boolean,
    default: false,
  },
  rounded: {
    type: Boolean,
    default: true,
  },
});

const activeColorClass = computed(() => {
  if (props.active) {
    return [
      "bg-blue-600 dark:bg-blue-600 text-white",
      "active:bg-blue-500 dark:active:bg-blue-700",
    ];
  } else {
    // 卡片内是纯白小块（见 surface.css），白底页面上是浅灰小块
    return ["surface-control"];
  }
});

const isRounded = computed(() => (props.rounded ? "rounded-control" : ""));
</script>
