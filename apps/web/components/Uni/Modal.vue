<template>
  <NModal
    v-bind="$attrs"
    :show="show"
    :mask-closable="maskClosable"
    :close-on-esc="closeOnEsc"
    @update:show="handleUpdateShow"
    @after-leave="emit('afterLeave')"
  >
    <div
      class="flex max-h-[85vh] w-full flex-col overflow-hidden rounded-modal bg-white text-gray-800 shadow-xl dark:bg-[#18181c] dark:text-zinc-100"
      :style="{ width: resolvedWidth }"
      role="dialog"
      aria-modal="true"
      :aria-label="ariaLabel || title || undefined"
    >
      <header
        v-if="hasHeader"
        class="flex shrink-0 items-start gap-3 px-5 pt-5"
      >
        <slot name="icon">
          <div
            v-if="icon"
            class="grid h-10 w-10 shrink-0 place-items-center rounded-pill bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
          >
            <IconifyIcon :icon="icon" width="20" height="20" />
          </div>
        </slot>
        <div class="min-w-0 flex-1">
          <slot name="header">
            <h3 v-if="title" class="truncate text-base font-semibold">
              {{ title }}
            </h3>
            <p
              v-if="subtitle"
              class="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400"
            >
              {{ subtitle }}
            </p>
          </slot>
        </div>
        <slot name="header-extra" />
        <button
          v-if="closable"
          type="button"
          class="grid h-8 w-8 shrink-0 place-items-center rounded-pill text-gray-500 transition hover:bg-black/5 active:scale-90 dark:text-gray-400 dark:hover:bg-white/10"
          aria-label="关闭"
          @click="handleClose"
        >
          <IconifyIcon
            icon="material-symbols:close-rounded"
            width="20"
            height="20"
          />
        </button>
      </header>

      <div
        class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5"
        :class="hasHeader ? 'pt-4' : 'pt-5'"
      >
        <slot></slot>
      </div>

      <footer
        v-if="$slots.footer"
        class="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pb-5"
      >
        <slot name="footer"></slot>
      </footer>
    </div>
  </NModal>
</template>

<script lang="ts" setup>
import { Icon as IconifyIcon } from "@iconify/vue";
import { useSlots, watch } from "vue";
import { useCloseWatcher } from "~/composables/useCloseWatcher";

defineOptions({
  inheritAttrs: false,
});

type UniModalSize = "sm" | "md" | "lg" | "xl";

const props = withDefaults(
  defineProps<{
    show: boolean;
    title?: string;
    subtitle?: string;
    icon?: string;
    size?: UniModalSize;
    maxWidth?: string | number;
    closable?: boolean;
    maskClosable?: boolean;
    closeOnEsc?: boolean;
    ariaLabel?: string;
  }>(),
  {
    title: "",
    subtitle: "",
    icon: "",
    size: "md",
    closable: true,
    maskClosable: true,
    closeOnEsc: true,
    ariaLabel: "",
  },
);

const emit = defineEmits<{
  "update:show": [value: boolean];
  close: [];
  afterLeave: [];
}>();

const sizeWidths: Record<UniModalSize, string> = {
  sm: "min(92vw, 380px)",
  md: "min(92vw, 460px)",
  lg: "min(92vw, 600px)",
  xl: "min(92vw, 860px)",
};

const resolvedWidth = computed(() => {
  if (props.maxWidth !== undefined && props.maxWidth !== null && props.maxWidth !== "") {
    const value =
      typeof props.maxWidth === "number"
        ? `${props.maxWidth}px`
        : props.maxWidth;
    return `min(92vw, ${value})`;
  }
  return sizeWidths[props.size ?? "md"];
});

const slots = useSlots();

const hasHeader = computed(
  () =>
    Boolean(props.title || props.subtitle || props.closable || props.icon) ||
    Boolean(slots.header || slots.icon || slots["header-extra"]),
);

const DISMISS_DEDUPE_MS = 120;
let lastDismissAt = 0;

watch(
  () => props.show,
  (visible) => {
    if (visible) lastDismissAt = 0;
  },
  { flush: "sync" },
);

function handleUpdateShow(value: boolean) {
  if (!value) {
    // 同一次 Esc / 系统返回可能同时触发 NModal 与 CloseWatcher，只响应一次
    if (Date.now() - lastDismissAt < DISMISS_DEDUPE_MS) return;
    lastDismissAt = Date.now();
    emit("update:show", false);
    return;
  }
  emit("update:show", value);
}

function requestClose() {
  if (Date.now() - lastDismissAt < DISMISS_DEDUPE_MS) return;
  lastDismissAt = Date.now();
  emit("close");
  emit("update:show", false);
}

function handleClose() {
  requestClose();
}

// 原生 CloseWatcher 接管系统返回 / Esc；提交中等关闭禁用态跟随 closeOnEsc，不绕过受控开关
useCloseWatcher(
  () => props.show,
  () => requestClose(),
  () => props.closeOnEsc,
);
</script>
