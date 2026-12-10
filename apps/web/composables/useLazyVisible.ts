import type { Ref } from "vue";

/** 找到最近的可滚动祖先元素；后台页面内容在 NScrollbar 里滚动，而不是 window。 */
export function findScrollParent(element: HTMLElement | null): HTMLElement | null {
  let current = element?.parentElement ?? null;
  while (current && current !== document.body) {
    const { overflowY } = getComputedStyle(current);
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/**
 * 监听元素是否进入（或接近）可视区域。
 * 以最近的滚动容器为观察根，这样 rootMargin 预加载距离在嵌套滚动区域里同样生效。
 */
export function useLazyVisible(
  getElement: () => HTMLElement | null,
  options: { rootMargin?: string; once?: boolean } = {},
): Ref<boolean> {
  const visible = ref(false);
  let observer: IntersectionObserver | null = null;

  onMounted(() => {
    const element = getElement();
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      visible.value = true;
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((entry) => entry.isIntersecting);
        visible.value = isVisible;
        if (isVisible && options.once) {
          observer?.disconnect();
          observer = null;
        }
      },
      { root: findScrollParent(element), rootMargin: options.rootMargin ?? "0px" },
    );
    observer.observe(element);
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
  });

  return visible;
}
