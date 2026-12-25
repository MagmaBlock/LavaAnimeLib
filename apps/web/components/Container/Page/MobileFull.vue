<template>
  <div>
    <div class="sticky top-0 z-20">
      <div class="container mx-auto">
        <slot name="head"></slot>
      </div>
    </div>
    <div class="container mx-auto" :class="bodyClass || 'sm:p-6 md:p-8'">
      <slot></slot>
    </div>
    <slot name="bottom"></slot>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ bodyClass?: string }>(), { bodyClass: "" });
</script>