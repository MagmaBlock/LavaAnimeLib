import { useDocumentVisibility, useIntervalFn, useStorage } from "@vueuse/core";
import type {
  PresenceHistoryData,
  PresenceSummary,
  PresenceUserListData,
} from "@lavaanime/shared";

export interface UseAdminPresenceOptions {
  /** 是否拉取在线用户名单（仪表盘只需要概览，可关掉） */
  users?: boolean;
  /** 是否拉取 24h 趋势（仪表盘不需要） */
  history?: boolean;
  intervalMs?: number;
  historyIntervalMs?: number;
}

export function useAdminPresence(options: UseAdminPresenceOptions = {}) {
  const {
    users: withUsers = true,
    history: withHistory = true,
    intervalMs = 10_000,
    historyIntervalMs = 60_000,
  } = options;

  const summary = ref<PresenceSummary | null>(null);
  const userList = ref<PresenceUserListData | null>(null);
  const history = ref<PresenceHistoryData | null>(null);
  const loading = ref(false);
  const lastUpdatedAt = ref<Date | null>(null);
  const errorMessage = ref<string | null>(null);
  const autoRefresh = useStorage("adminPresenceAutoRefresh", true);

  async function loadLive(): Promise<void> {
    loading.value = true;
    try {
      const requests = [
        api.get("/v2/admin/presence/summary", { noCatch: true, timeout: 10_000 }),
        withUsers
          ? api.get("/v2/admin/presence/users", {
              noCatch: true,
              timeout: 10_000,
              params: { limit: 100 },
            })
          : Promise.resolve(null),
      ] as const;

      const [summaryResult, usersResult] = await Promise.all(requests);

      if (summaryResult.data?.code === 200) summary.value = summaryResult.data.data;
      if (usersResult && usersResult.data?.code === 200) {
        userList.value = usersResult.data.data;
      }
      lastUpdatedAt.value = new Date();
      errorMessage.value = null;
    } catch {
      errorMessage.value = "在线数据加载失败，稍后会自动重试";
    } finally {
      loading.value = false;
    }
  }

  async function loadHistory(): Promise<void> {
    if (!withHistory) return;
    try {
      const result = await api.get("/v2/admin/presence/history", {
        noCatch: true,
        timeout: 10_000,
        params: { hours: 24 },
      });
      if (result.data?.code === 200) history.value = result.data.data;
    } catch {
      // 趋势加载失败不影响实时数据
    }
  }

  const liveTimer = useIntervalFn(() => void loadLive(), intervalMs, {
    immediate: false,
    immediateCallback: false,
  });
  const historyTimer = useIntervalFn(() => void loadHistory(), historyIntervalMs, {
    immediate: false,
    immediateCallback: false,
  });

  function pause(): void {
    liveTimer.pause();
    historyTimer.pause();
  }

  function resume(): void {
    liveTimer.resume();
    if (withHistory) historyTimer.resume();
  }

  function refresh(): void {
    void loadLive();
    void loadHistory();
  }

  const visibility = useDocumentVisibility();
  watch(visibility, (value) => {
    if (value === "visible") {
      if (autoRefresh.value) resume();
      refresh();
    } else {
      pause();
    }
  });

  watch(autoRefresh, (value) => {
    if (value) {
      resume();
      refresh();
    } else {
      pause();
    }
  });

  onMounted(() => {
    refresh();
    if (autoRefresh.value) resume();
  });

  onBeforeUnmount(pause);

  return {
    summary,
    userList,
    history,
    loading,
    lastUpdatedAt,
    errorMessage,
    autoRefresh,
    refresh,
    loadLive,
    loadHistory,
  };
}
