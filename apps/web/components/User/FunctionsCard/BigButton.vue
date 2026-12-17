<template>
  <button
    type="button"
    class="surface-card flex w-full min-w-0 flex-col items-center justify-center gap-2 bg-[#F4F5F7] px-2 py-3.5 text-gray-700 transition hover:bg-[#ECEEF1] active:scale-95 dark:bg-zinc-800/80 dark:text-zinc-100 dark:hover:bg-zinc-800 sm:py-4 rounded-card"
  >
    <span class="relative grid place-items-center">
      <slot name="icon" :size="28"></slot>
      <span
        v-if="active"
        class="absolute -right-1 -top-0.5 h-2 w-2 rounded-pill bg-emerald-500 ring-2 ring-[#F4F5F7] dark:ring-zinc-800"
        aria-hidden="true"
      ></span>
    </span>
    <span class="max-w-full truncate text-xs font-medium sm:text-[13px]">
      <slot name="name"></slot>
    </span>
  </button>
</template>

<script setup>
defineProps({
  active: {
    type: Boolean,
    default: false,
  },
});
</script>
