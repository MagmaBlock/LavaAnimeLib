<template>
  <div>
    <div
      class="grid h-9 w-9 cursor-pointer place-items-center rounded-pill border border-gray-100 bg-white/95 text-gray-600 shadow-md backdrop-blur transition-transform hover:scale-110 active:scale-100 dark:border-zinc-700 dark:bg-zinc-800/95 dark:text-gray-200"
    >
      <Icon
        name="material-symbols:chevron-right"
        size="20"
        v-if="direction == 'right'"
      />
      <Icon
        name="material-symbols:chevron-left"
        size="20"
        v-if="direction == 'left'"
      />
    </div>
  </div>
</template>

<script setup>
defineProps({
  direction: {
    type: String,
  },
});
</script>
