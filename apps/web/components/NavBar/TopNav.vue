<template>
  <header
    ref="headerRef"
    class="nav-page-header w-full select-none"
    :class="[sticky ? 'sticky top-0 z-20' : '', isScrolled ? 'is-scrolled' : '']"
  >
    <div
      aria-hidden="true"
      class="page-header-bg bg-white/85 backdrop-blur-xl transition-opacity duration-200 dark:bg-[#101014]/85"
      :class="isScrolled ? 'opacity-100' : 'opacity-0'"
    ></div>
    <div
      class="nav-page-header-row relative flex items-center gap-3"
      :class="innerClass"
    >
      <button
        type="button"
        class="glass-circle-btn grid h-10 w-10 shrink-0 place-items-center rounded-pill"
        aria-label="返回"
        @click.stop="backHandler"
      >
        <Icon
          name="material-symbols:chevron-left"
          size="24"
          class="-ml-0.5"
        ></Icon>
      </button>
      <h1
        class="min-w-0 flex-1 truncate text-[22px] font-bold leading-8 tracking-tight text-zinc-900 lg:text-2xl dark:text-zinc-50"
      >
        {{ title }}
      </h1>
      <div v-if="$slots.trailing" class="flex shrink-0 items-center gap-2">
        <slot name="trailing"></slot>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    title?: string;
    fallback?: string;
    back?: string;
    alwaysFallback?: boolean;
    innerClass?: string;
    sticky?: boolean;
  }>(),
  {
    title: "",
    fallback: "/",
    back: undefined,
    alwaysFallback: false,
    innerClass: "px-4 sm:px-6 md:px-8",
    sticky: true,
  },
);

const emits = defineEmits(["back"]);
const router = useRouter();
const route = useRoute();
const { back: safeBack } = useSafeBack();

const headerRef = ref<HTMLElement | null>(null);
const isScrolled = ref(false);

let scrollEl: HTMLElement | null = null;

const backHandler = () => {
  emits("back");
  if (props.back) {
    router.push(props.back);
    return;
  }
  safeBack(props.fallback, props.alwaysFallback);
};

const readScrollTop = () => {
  if (scrollEl) return scrollEl.scrollTop;
  return (
    window.scrollY ||
    document.scrollingElement?.scrollTop ||
    document.documentElement.scrollTop ||
    0
  );
};

const updateScrollState = (scrollTop: number) => {
  isScrolled.value = scrollTop > 8;
};

const onScroll = () => {
  updateScrollState(readScrollTop());
};

onMounted(() => {
  const container = headerRef.value?.closest(".n-scrollbar-container");
  scrollEl = container instanceof HTMLElement ? container : null;
  if (scrollEl) {
    scrollEl.addEventListener("scroll", onScroll, { passive: true });
  } else {
    window.addEventListener("scroll", onScroll, { passive: true });
  }
  onScroll();
});

onUnmounted(() => {
  if (scrollEl) {
    scrollEl.removeEventListener("scroll", onScroll);
  } else {
    window.removeEventListener("scroll", onScroll);
  }
  scrollEl = null;
});

// 路由切换后滚动容器会回顶，重新同步顶栏底色状态
watch(
  () => route.path,
  () => {
    nextTick(() => {
      onScroll();
      requestAnimationFrame(onScroll);
    });
  },
);
</script>

<style scoped>
.nav-page-header {
  border-radius: inherit;
}

.page-header-bg {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  /* 避开右侧 Naive UI 滚动条 rail，绝不压住右侧滚动条 */
  right: 8px;
  border-radius: inherit;
  pointer-events: none;
}

@media (min-width: 1024px) {
  .page-header-bg {
    right: 12px;
  }
}

.nav-page-header-row {
  padding-top: calc(0.75rem + env(safe-area-inset-top, 0px));
  padding-bottom: 0.75rem;
}

@media (min-width: 1024px) {
  .nav-page-header-row {
    padding-top: 1rem;
    padding-bottom: 0.75rem;
  }
}
</style>
