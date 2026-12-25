import {
  getCurrentInstance,
  getCurrentScope,
  onScopeDispose,
  onUnmounted,
  watch,
  type Ref,
} from "vue";

type BooleanSource = Ref<boolean> | (() => boolean);

interface CloseWatcherLike {
  addEventListener(type: "close", listener: () => void): void;
  removeEventListener(type: "close", listener: () => void): void;
  destroy(): void;
}

type CloseWatcherCtor = new () => CloseWatcherLike;

function readBoolean(source: BooleanSource): boolean {
  return Boolean(typeof source === "function" ? source() : source.value);
}

function resolveCloseWatcherCtor(): CloseWatcherCtor | null {
  if (typeof window === "undefined" || !("CloseWatcher" in window)) {
    return null;
  }
  const ctor = (window as unknown as { CloseWatcher?: unknown }).CloseWatcher;
  return typeof ctor === "function" ? (ctor as CloseWatcherCtor) : null;
}

/**
 * 接入原生 CloseWatcher（Chrome / Android Chrome 等支持端）：
 * - 弹窗或抽屉打开时创建 watcher，系统返回键 / Esc 触发 `close` 时调用 onClose；
 * - 关闭/卸载时安全 destroy，close 回调内先置空再销毁，避免二次销毁与 Esc 重复触发；
 * - 不支持 CloseWatcher 的浏览器静默跳过，不影响原有 NModal / NDrawer 的 Esc 与遮罩关闭。
 */
export function useCloseWatcher(
  isOpen: BooleanSource,
  onClose: () => void,
  enabled: BooleanSource = () => true,
): { destroy: () => void } {
  const ResolvedCloseWatcher = resolveCloseWatcherCtor();
  if (!ResolvedCloseWatcher) {
    return { destroy: () => {} };
  }
  const CloseWatcherCtor: CloseWatcherCtor = ResolvedCloseWatcher;

  let watcher: CloseWatcherLike | null = null;
  let armed = false;

  function destroyWatcher() {
    armed = false;
    const current = watcher;
    watcher = null;
    if (!current) return;
    try {
      current.removeEventListener("close", handleClose);
    } catch {
      // 浏览器可能已随 close 事件自动销毁监听
    }
    try {
      current.destroy();
    } catch {
      // 已关闭或非活跃 watcher 的 destroy 可能抛错，安全忽略
    }
  }

  function handleClose() {
    if (!armed) return;
    // 先解除句柄并销毁，再通知业务关闭；onClose 内同步改 isOpen 时不会再二次销毁
    armed = false;
    const current = watcher;
    watcher = null;
    if (current) {
      try {
        current.removeEventListener("close", handleClose);
      } catch {
        // ignore
      }
      try {
        current.destroy();
      } catch {
        // ignore
      }
    }
    onClose();
  }

  function sync() {
    const shouldWatch = readBoolean(isOpen) && readBoolean(enabled);
    if (shouldWatch) {
      if (watcher) return;
      try {
        const created = new CloseWatcherCtor();
        watcher = created;
        armed = true;
        created.addEventListener("close", handleClose);
      } catch {
        watcher = null;
        armed = false;
      }
      return;
    }
    destroyWatcher();
  }

  const stopWatch = watch(
    [() => readBoolean(isOpen), () => readBoolean(enabled)],
    sync,
    { immediate: true, flush: "sync" },
  );

  function cleanup() {
    stopWatch();
    destroyWatcher();
  }

  if (getCurrentInstance()) {
    onUnmounted(cleanup);
  } else if (getCurrentScope()) {
    onScopeDispose(cleanup);
  }

  return { destroy: destroyWatcher };
}