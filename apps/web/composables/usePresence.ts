import { useDocumentVisibility } from "@vueuse/core";
import type { PresencePlaybackPayload } from "~/utils/presence";
import { getToken } from "~/utils/token";

const HEARTBEAT_INTERVAL_MS = 30_000;
const STATE_PUSH_DELAY_MS = 1200;
const SESSION_STORAGE_KEY = "presenceSessionId";
const DEVICE_STORAGE_KEY = "presenceDeviceId";
const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const EXCLUDED_PREFIXES = ["/admin", "/auth"];

interface PresencePageState {
  path: string;
  animeId: number | null;
  episode: string | null;
}

interface RouterLike {
  currentRoute: { value: { path: string } };
}

const state = reactive({
  playback: null as PresencePlaybackPayload | null,
  page: { path: "/", animeId: null, episode: null } as PresencePageState,
});

let started = false;
let sessionId = "";
let deviceId = "";
let apiBase = "";
let routerRef: RouterLike | null = null;
let playbackProvider: (() => PresencePlaybackPayload | null) | null = null;
let leaving = false;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

function randomId(): string {
  const cryptoObj = typeof crypto !== "undefined" ? crypto : undefined;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoObj?.getRandomValues) cryptoObj.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readOrCreateId(storage: Storage, key: string): string {
  try {
    const existing = storage.getItem(key);
    if (existing && ID_PATTERN.test(existing)) return existing;
    const next = randomId();
    storage.setItem(key, next);
    return next;
  } catch {
    return randomId();
  }
}

function shouldTrackPath(path: string): boolean {
  return !EXCLUDED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function apiUrl(path: string): string {
  return `${apiBase}${path}`;
}

function syncPage(path: string, animeId: number | null, episode: string | null): void {
  state.page = { path, animeId, episode };
}

async function push(): Promise<void> {
  if (!started || !sessionId || leaving) return;
  // 以路由的实时路径为准，避免初始路由竞态把 /admin、/auth 上报成 "/"
  const livePath = routerRef?.currentRoute.value.path ?? state.page.path;
  if (!shouldTrackPath(livePath)) return;

  // 心跳时向播放页取一次最新进度，保证 currentTime 不是「上次播放/暂停时」的旧值
  if (playbackProvider) {
    try {
      state.playback = playbackProvider();
    } catch {
      state.playback = null;
    }
  }

  const token = getToken();

  try {
    await fetch(apiUrl("/v2/presence/heartbeat"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify({
        sessionId,
        deviceId,
        page: state.page,
        playback: state.playback,
      }),
    });
  } catch {
    // 心跳失败静默处理，等下一次
  }
}

function pushSoon(delay = STATE_PUSH_DELAY_MS): void {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void push();
  }, delay);
}

function startHeartbeat(): void {
  if (heartbeatTimer) return;
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
  heartbeatTimer = setInterval(() => {
    void push();
  }, HEARTBEAT_INTERVAL_MS);
}

function stopHeartbeat(): void {
  if (!heartbeatTimer) return;
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
}

function sendLeave(): void {
  if (!sessionId) return;
  leaving = true;
  const token = getToken();
  try {
    void fetch(apiUrl("/v2/presence/leave"), {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    // 页面已经在卸载，失败也没关系
  }
}

function applyRoute(path: string, animeId: number | null, episode: string | null): void {
  if (!shouldTrackPath(path)) {
    // 管理后台 / 登录页不计入在线，离开时立刻清掉会话
    state.page = { path, animeId: null, episode: null };
    state.playback = null;
    stopHeartbeat();
    sendLeave();
    return;
  }

  syncPage(path, animeId, episode);
  leaving = false;
  startHeartbeat();
  pushSoon(300);
}

function start(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  sessionId = readOrCreateId(window.sessionStorage, SESSION_STORAGE_KEY);
  deviceId = readOrCreateId(window.localStorage, DEVICE_STORAGE_KEY);
  apiBase = ((useRuntimeConfig().public.apiBaseUrl as string | undefined) || "").replace(
    /\/+$/,
    ""
  );

  const router = useRouter();
  routerRef = router;

  const routeToState = (route: typeof router.currentRoute.value) => {
    const la = route.name === "anime-la" ? Number(route.params.la) : Number.NaN;
    const episode = typeof route.query.episode === "string" ? route.query.episode : null;
    return {
      path: route.path,
      animeId: Number.isFinite(la) && la > 0 ? la : null,
      episode,
    };
  };

  // 路由还没就绪时不要先按 "/" 上报，否则 /admin、/auth 会先产生一条多余会话
  void router.isReady().then(() => {
    const resolved = routeToState(router.currentRoute.value);
    applyRoute(resolved.path, resolved.animeId, resolved.episode);
  });

  router.afterEach((to) => {
    const next = routeToState(to);
    applyRoute(next.path, next.animeId, next.episode);
  });

  const visibility = useDocumentVisibility();
  watch(visibility, (value) => {
    if (value === "visible") {
      startHeartbeat();
      void push();
    } else {
      stopHeartbeat();
      // 最后推一次当前状态，之后交给 75s TTL 判定离线
      void push();
    }
  });

  window.addEventListener("pagehide", () => {
    stopHeartbeat();
    sendLeave();
  });

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    if (!shouldTrackPath(routerRef?.currentRoute.value.path ?? "")) return;
    leaving = false;
    startHeartbeat();
    void push();
  });
}

function setPlayback(playback: PresencePlaybackPayload | null): void {
  state.playback = playback;
  pushSoon();
}

function clearPlayback(): void {
  if (state.playback === null) return;
  state.playback = null;
  pushSoon();
}

/** 播放页注册一个「取当前进度」的函数，心跳发送前会调用它。 */
function setPlaybackProvider(provider: () => PresencePlaybackPayload | null): void {
  playbackProvider = provider;
}

function clearPlaybackProvider(provider?: () => PresencePlaybackPayload | null): void {
  if (provider && playbackProvider !== provider) return;
  playbackProvider = null;
}

export function usePresence() {
  return {
    state,
    start,
    setPlayback,
    clearPlayback,
    setPlaybackProvider,
    clearPlaybackProvider,
  };
}
