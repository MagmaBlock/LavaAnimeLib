<template>
  <div
    v-if="capability && (capability.verdict === 'unsupported' || capability.audioWarning)"
    class="rounded-control bg-gray-50 dark:bg-zinc-800/70 px-3 py-2.5 sm:px-4"
  >
    <div class="flex items-start gap-2.5">
      <i
        class="bi bi-exclamation-circle mt-0.5 shrink-0 text-amber-500"
        aria-hidden="true"
      ></i>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium text-gray-800 dark:text-gray-100">
          {{ capability.verdict === "unsupported" ? "当前浏览器可能无法播放此视频" : "音轨可能没有声音" }}
        </p>
        <p class="mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-300">
          {{ capability.reason || capability.audioWarning }}
        </p>
        <p class="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
          可以点击下方外部播放器按钮播放，或切换到其他片源。
        </p>
        <div v-if="alternativeName && switchSource" class="mt-2 flex flex-wrap gap-2">
          <NButton size="small" secondary @click="switchSource">
            切换到其他片源
          </NButton>
          <span class="self-center truncate text-xs text-gray-500 dark:text-gray-400">
            {{ alternativeName }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MediaCapabilityResult } from "~/composables/media-capability";

defineProps<{
  capability?: MediaCapabilityResult | null
  alternativeName?: string | null
  switchSource?: (() => void) | null
}>()
</script>
