import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRenderer, defineComponent, nextTick, ref } from "vue";
import { useCloseWatcher } from "../composables/useCloseWatcher";

class FakeCloseWatcher {
  static instances: FakeCloseWatcher[] = [];
  listeners = new Set<() => void>();
  destroyCalls = 0;
  destroyThrows = false;
  destroyed = false;

  constructor() {
    FakeCloseWatcher.instances.push(this);
  }

  addEventListener(type: string, listener: () => void) {
    if (type === "close") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: () => void) {
    if (type === "close") this.listeners.delete(listener);
  }

  destroy() {
    this.destroyCalls += 1;
    if (this.destroyThrows) throw new Error("CloseWatcher already destroyed");
    this.destroyed = true;
  }

  emitClose() {
    for (const listener of [...this.listeners]) listener();
  }
}

const nodeOps = {
  patchProp() {},
  insert() {},
  remove() {},
  createElement() {
    return {};
  },
  createText(text: string) {
    return { text };
  },
  createComment(text: string) {
    return { comment: text };
  },
  setText() {},
  setElementText() {},
  parentNode() {
    return null;
  },
  nextSibling() {
    return null;
  },
};

const { createApp } = createRenderer(nodeOps as any);

function mountSetup(setup: () => void) {
  const app = createApp(
    defineComponent({
      setup,
      render: () => null,
    }),
  );
  app.mount({});
  return app;
}

function stubCloseWatcher() {
  vi.stubGlobal("window", { CloseWatcher: FakeCloseWatcher });
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeCloseWatcher.instances = [];
});

describe("useCloseWatcher 行为与生命周期", () => {
  it("不支持 CloseWatcher 的浏览器静默跳过、零报错、不破坏 Esc", async () => {
    delete (globalThis as any).window;
    const open = ref(true);
    const onClose = vi.fn();
    const app = mountSetup(() => {
      useCloseWatcher(open, onClose);
    });
    open.value = false;
    await nextTick();
    open.value = true;
    await nextTick();
    app.unmount();
    expect(onClose).not.toHaveBeenCalled();

    vi.stubGlobal("window", {});
    const app2 = mountSetup(() => {
      useCloseWatcher(open, onClose);
    });
    app2.unmount();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("打开时创建 watcher，close 事件调用一次 onClose 并安全销毁", async () => {
    stubCloseWatcher();
    const open = ref(false);
    const onClose = vi.fn();
    const app = mountSetup(() => {
      useCloseWatcher(open, onClose);
    });
    expect(FakeCloseWatcher.instances).toHaveLength(0);

    open.value = true;
    await nextTick();
    expect(FakeCloseWatcher.instances).toHaveLength(1);
    const watcher = FakeCloseWatcher.instances[0];
    expect(watcher.listeners.size).toBe(1);

    watcher.emitClose();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(watcher.destroyCalls).toBe(1);
    expect(watcher.listeners.size).toBe(0);

    // 同一 watcher 即使再次收到 close 也不会重复回调
    watcher.emitClose();
    expect(onClose).toHaveBeenCalledTimes(1);
    app.unmount();
  });

  it("close 回调内同步把 isOpen 置 false 时，不二次销毁也不与 Esc 重复触发", async () => {
    stubCloseWatcher();
    const open = ref(true);
    const onClose = vi.fn(() => {
      open.value = false;
    });
    const app = mountSetup(() => {
      useCloseWatcher(open, onClose);
    });
    expect(FakeCloseWatcher.instances).toHaveLength(1);
    const watcher = FakeCloseWatcher.instances[0];

    watcher.emitClose();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(watcher.destroyCalls).toBe(1);
    expect(watcher.listeners.size).toBe(0);
    // 再次模拟 NModal 原生 Esc 触发的关闭请求，状态已落稳不重复
    watcher.emitClose();
    expect(onClose).toHaveBeenCalledTimes(1);
    app.unmount();
  });

  it("主动关闭或组件卸载时销毁 watcher，且回调抛出 destroy 错误也能兜底", async () => {
    stubCloseWatcher();
    const open = ref(true);
    const onClose = vi.fn();
    const app = mountSetup(() => {
      useCloseWatcher(open, onClose);
    });
    const first = FakeCloseWatcher.instances[0];
    expect(first).toBeTruthy();

    open.value = false;
    await nextTick();
    expect(first.destroyCalls).toBe(1);
    expect(onClose).not.toHaveBeenCalled();

    open.value = true;
    await nextTick();
    expect(FakeCloseWatcher.instances).toHaveLength(2);
    const second = FakeCloseWatcher.instances[1];
    second.destroyThrows = true;
    expect(() => app.unmount()).not.toThrow();
    expect(second.destroyCalls).toBe(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("enabled 控制启用态：禁用时销毁、恢复时重建，关闭态不创建 watcher", async () => {
    stubCloseWatcher();
    const open = ref(true);
    const enabled = ref(false);
    const onClose = vi.fn();
    const app = mountSetup(() => {
      useCloseWatcher(open, onClose, enabled);
    });
    expect(FakeCloseWatcher.instances).toHaveLength(0);

    enabled.value = true;
    await nextTick();
    expect(FakeCloseWatcher.instances).toHaveLength(1);
    const first = FakeCloseWatcher.instances[0];

    enabled.value = false;
    await nextTick();
    expect(first.destroyCalls).toBe(1);

    enabled.value = true;
    await nextTick();
    expect(FakeCloseWatcher.instances).toHaveLength(2);

    open.value = false;
    await nextTick();
    expect(FakeCloseWatcher.instances[1].destroyCalls).toBe(1);
    open.value = true;
    await nextTick();
    expect(FakeCloseWatcher.instances).toHaveLength(3);
    app.unmount();
  });

  it("支持 getter 形式入参，close 事件里 destroy 抛错仍调用 onClose", async () => {
    stubCloseWatcher();
    const open = ref(true);
    const enabled = ref(true);
    const onClose = vi.fn();
    const app = mountSetup(() => {
      useCloseWatcher(() => open.value, onClose, () => enabled.value);
    });
    const watcher = FakeCloseWatcher.instances[0];
    watcher.destroyThrows = true;
    expect(() => watcher.emitClose()).not.toThrow();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(watcher.destroyCalls).toBe(1);
    app.unmount();
  });
});

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(webRoot, relativePath), "utf8");
}

describe("CloseWatcher 接入契约", () => {
  it("UniModal 全站接入并遵循 closeOnEsc 受控禁用态", () => {
    const source = readSource("components/Uni/Modal.vue");
    expect(source).toContain("useCloseWatcher(");
    expect(source).toContain("() => props.closeOnEsc");
    expect(source).toContain("DISMISS_DEDUPE_MS");
  });

  it("后台抽屉、播放页与常见手机 NDrawer 均已接入", () => {
    const files = [
      "layouts/admin.vue",
      "pages/anime/[[la]].vue",
      "pages/admin/drive.vue",
      "pages/admin/anime.vue",
      "components/Anime/InfoPanel.vue",
      "components/Anime/Subtitle/Control.vue",
      "components/Anime/AdminTool.vue",
      "components/Container/Menu/Large.vue",
    ];
    for (const file of files) {
      expect(readSource(file), file).toContain("useCloseWatcher(");
    }
  });
});