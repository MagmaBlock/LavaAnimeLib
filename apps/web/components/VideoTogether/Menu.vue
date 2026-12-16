<template>
  <!-- VideoTogether 弹窗 -->
  <NModal
    :show="show"
    class="select-none"
    @update:show="(value) => emit('update:show', value)"
  >
    <div
      class="w-[min(92vw,460px)] rounded-2xl bg-white p-5 text-gray-800 dark:bg-[#18181c] dark:text-zinc-100"
      role="dialog"
      aria-modal="true"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2.5">
          <div
            class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
          >
            <Icon name="material-symbols:group" size="20" />
          </div>
          <div class="min-w-0">
            <h3 class="truncate text-base font-semibold">VideoTogether</h3>
            <p class="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
              <span
                class="h-1.5 w-1.5 rounded-full"
                :class="isEnable ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-zinc-600'"
              ></span>
              {{ isEnable ? "已开启，页面右下角会出现悬浮图标" : "当前未开启" }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-500 transition hover:bg-black/5 active:scale-90 dark:text-gray-400 dark:hover:bg-white/10"
          aria-label="关闭"
          @click="emit('update:show', false)"
        >
          <Icon name="material-symbols:close" size="20" />
        </button>
      </div>

      <p class="mt-4 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
        您可以使用此功能与其他番剧库用户一起观看视频。<br />
        在右下角悬浮窗中创建房间，并与其他用户分享您的房间。
      </p>

      <NCollapse class="mt-3">
        <NCollapseItem title="如何使用？">
          <div class="text-sm leading-relaxed">
            打开下方开关后，您应该能在浏览器右下角看到一个图标，点击打开。由房主设备创建一个房间，其他观众仅需同样在番剧库打开此功能后进入房间。从机会自动同步房主的浏览操作。建议您和其他观众连麦以获得更佳体验。
          </div>
        </NCollapseItem>
        <NCollapseItem title="播放时，非房主无法操作？">
          <div class="text-sm leading-relaxed">
            这是正常现象，您的进度条会持续和主机同步。
          </div>
        </NCollapseItem>
        <NCollapseItem title="播放的话数/视频不同怎么办？">
          <div class="text-sm leading-relaxed">
            由于技术实现原因，可能出现您和主机播放话数/视频不同的情况。请与主机沟通确保播放了同一个视频。
          </div>
        </NCollapseItem>
      </NCollapse>

      <div
        class="mt-4 flex items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-zinc-800"
      >
        <span class="text-xs text-gray-500 dark:text-gray-400">
          <NA
            class="text-blue-600 hover:underline dark:text-blue-400"
            href="https://videotogether.github.io/zh-cn/"
            target="_blank"
          >
            VideoTogether
          </NA>
          提供技术支持
        </span>
        <div class="flex items-center gap-2">
          <span class="text-sm">{{ isEnable ? "已开启" : "已关闭" }}</span>
          <NSwitch v-model:value="isEnable" />
        </div>
      </div>
    </div>
  </NModal>
</template>

<script lang="ts" setup>
import { useStorage } from "@vueuse/core";

defineProps({
  show: {
    type: Boolean,
    default: false,
  },
});
const emit = defineEmits(["update:show"]);

const router = useRouter();
const isEnable = useStorage("enableVideoTogether", false);

watch(isEnable, () => {
  if (isEnable.value === false) {
    router.go(0);
  }
});
</script>
