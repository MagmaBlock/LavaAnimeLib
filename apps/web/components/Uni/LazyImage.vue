<!--
  懒加载封面图：进入（接近）可视区域后才排队加载，并通过共享队列限制并发与发起频率，
  避免一次性向有频率限制的封面镜像站发出大量请求。加载失败时会温和地重试几次。
-->
<template>
  <div ref="root" class="relative h-full w-full">
    <img
      v-if="src && renderSrc"
      :key="attempt"
      :src="renderSrc"
      :alt="alt"
      decoding="async"
      class="h-full w-full object-cover transition-opacity duration-300"
      :class="[imgClass, status === 'loaded' ? 'opacity-100' : 'opacity-0']"
      @load="handleLoad"
      @error="handleError"
    />
    <div
      v-if="!src || status === 'failed'"
      class="absolute inset-0 grid place-items-center"
      :title="src ? '封面加载失败，滚动离开后再回来会重新加载' : undefined"
    >
      <Icon
        :icon="src ? 'fluent:image-off-24-regular' : 'fluent:image-24-regular'"
        :width="iconSize"
        :height="iconSize"
        class="text-gray-400"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { useTemplateRef } from "vue";
import {
  coverImageQueue,
  getImageRetryDelay,
  hasImageLoaded,
  markImageLoaded,
  type ImageLoadTicket,
} from "~/utils/image-load-queue";

type Status = "idle" | "queued" | "loading" | "loaded" | "retrying" | "failed";

const props = withDefaults(
  defineProps<{
    src?: string | null;
    alt?: string;
    imgClass?: string;
    iconSize?: number;
    /** 提前多少距离开始加载，默认提前约一屏的一部分 */
    rootMargin?: string;
  }>(),
  { src: null, alt: "", imgClass: "", iconSize: 14, rootMargin: "200px 0px" },
);

const root = useTemplateRef<HTMLElement>("root");
const visible = useLazyVisible(() => root.value, { rootMargin: props.rootMargin });
const status = ref<Status>("idle");
const renderSrc = ref<string | null>(null);
const attempt = ref(0);

let ticket: ImageLoadTicket | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function clearPending() {
  ticket?.cancel();
  ticket = null;
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function enqueue() {
  const src = props.src;
  if (!src) return;
  if (hasImageLoaded(src)) {
    // 已经成功加载过的封面直接显示，命中浏览器缓存，不再占用队列名额。
    renderSrc.value = src;
    status.value = "loading";
    return;
  }
  status.value = "queued";
  ticket = coverImageQueue.request(() => {
    renderSrc.value = src;
    status.value = "loading";
  });
}

function handleLoad() {
  ticket?.release("success");
  ticket = null;
  if (props.src) markImageLoaded(props.src);
  status.value = "loaded";
  attempt.value = 0;
}

function handleError() {
  ticket?.release("failure");
  ticket = null;
  const delay = getImageRetryDelay(attempt.value + 1);
  if (delay === null) {
    status.value = "failed";
    renderSrc.value = null;
    return;
  }
  status.value = "retrying";
  renderSrc.value = null;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    attempt.value += 1;
    if (visible.value) enqueue();
    else status.value = "idle";
  }, delay);
}

watch(visible, (isVisible) => {
  if (isVisible) {
    if (status.value === "idle") enqueue();
    else if (status.value === "failed") {
      // 失败后再次滚动进入可视区域时，重新给一次完整的重试机会。
      attempt.value = 0;
      enqueue();
    }
    return;
  }
  // 还没轮到就被滚出可视区域：让出名额，优先加载当前屏幕上的封面。
  if (status.value === "queued") {
    clearPending();
    status.value = "idle";
  }
});

watch(
  () => props.src,
  () => {
    clearPending();
    renderSrc.value = null;
    attempt.value = 0;
    status.value = "idle";
    if (visible.value) enqueue();
  },
);

onBeforeUnmount(clearPending);
</script>
