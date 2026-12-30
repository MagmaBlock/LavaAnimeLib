import { useLocalStorage, watchDebounced } from "@vueuse/core";
import type {
  DanmakuComment,
  DanmakuMatchResult,
  DanmakuPool,
  DanmakuPoolListResult,
  DanmakuUnavailableReason,
} from "@lavaanime/shared";
import type { AnimeStore } from "./anime";

export type DanmakuStatus = "idle" | "matching" | "ready" | "unavailable" | "error";

export interface DanmakuPoolRef {
  animeId: string;
  animeTitle: string;
  episodeId: string;
  episodeNumber: string;
  episodeTitle: string;
  /** 服务端签发的弹幕池凭证 */
  token: string;
}

/** artplayer-plugin-danmuku 的弹幕项 */
interface ArtplayerDanmu {
  text: string;
  time: number;
  mode: 0 | 1 | 2;
  color: string;
  border: boolean;
}

/** 仅声明本项目用到的插件能力 */
interface DanmakuPlugin {
  /** 替换弹幕源配置；必须配合无参 load() 才会清空旧队列 */
  config: (option: { danmuku: ArtplayerDanmu[] }) => unknown;
  /** 无参调用 = 重置后重新加载 option.danmuku */
  load: () => Promise<unknown>;
  show: () => unknown;
  hide: () => unknown;
  readonly isHide: boolean;
}

type ArtplayerWithDanmaku = {
  on: (event: string, handler: (...args: unknown[]) => void) => void;
  plugins?: { artplayerPluginDanmuku?: DanmakuPlugin };
};

/**
 * 取播放器上的弹幕插件实例。
 *
 * artplayer 用 `Object.defineProperty`（不可配置、不可写）挂载插件结果，
 * 经 Vue 响应式代理读取会违反 Proxy 不变量直接抛错，因此必须先 toRaw。
 */
function getPlugin(instance: unknown): DanmakuPlugin | null {
  if (!instance) return null;
  const art = toRaw(instance as object) as ArtplayerWithDanmaku;
  return art.plugins?.artplayerPluginDanmuku ?? null;
}

function toArtplayerDanmaku(comments: DanmakuComment[]): ArtplayerDanmu[] {
  return comments.map((comment) => ({
    text: comment.text,
    time: comment.time,
    mode: comment.mode,
    color: comment.color,
    border: true,
  }));
}

/**
 * 弹幕池匹配与播放器插件联动。
 *
 * 匹配流程全自动：剧集变化后静默匹配 Bangumi 关联的弹幕池并拉取弹幕；
 * 任何失败都只反映在状态上，不阻塞播放。手动选择弹幕池由外部二级菜单调用。
 */
export function useDanmaku(anime: AnimeStore) {
  /** 弹幕开关（与播放器控制栏按钮双向同步） */
  const enabled = useLocalStorage("danmakuEnabled", true);

  const state = reactive({
    configured: true,
    status: "idle" as DanmakuStatus,
    reason: undefined as DanmakuUnavailableReason | undefined,
    errorMessage: "",
    pool: null as DanmakuPoolRef | null,
    commentCount: 0,
    loading: false,
  });

  const pools = ref<DanmakuPool[]>([]);
  const poolsLoading = ref(false);
  const matchedAnimeId = ref<string | null>(null);
  const keyword = ref("");

  /**
   * 每次匹配/选池递增，用于丢弃过期响应（快速切集时旧请求可能后到）。
   * 同时保存当前弹幕队列，播放器实例重建后可直接回放。
   */
  let matchToken = 0;
  let currentDanmu: ArtplayerDanmu[] = [];

  function plugin(): DanmakuPlugin | null {
    return getPlugin(anime.artInstance);
  }

  /**
   * 替换播放器中的弹幕队列。
   * 插件的 load(items) 是追加语义，只有先写入 option.danmuku 再无参 load() 才会清空旧队列。
   */
  async function applyQueue(items: ArtplayerDanmu[]) {
    const target = plugin();
    if (!target) return;
    target.config({ danmuku: items });
    await target.load();
  }

  function clearQueue() {
    currentDanmu = [];
    void applyQueue([]);
  }

  function resetPool(status: DanmakuStatus, reason?: DanmakuUnavailableReason) {
    state.status = status;
    state.reason = reason;
    state.errorMessage = "";
    state.pool = null;
    state.commentCount = 0;
    clearQueue();
  }

  async function loadComments(
    animeId: string,
    episodeId: string,
    poolToken: string,
    requestToken: number
  ) {
    state.loading = true;
    try {
      const response = await api.get("/v2/anime/danmaku/comment", {
        params: {
          id: anime.laID,
          animeId,
          episodeId,
          token: poolToken,
        },
        noCatch: true,
      });
      if (requestToken !== matchToken) return;

      const comments: DanmakuComment[] =
        (response.data.data?.comments as DanmakuComment[]) ?? [];
      currentDanmu = toArtplayerDanmaku(comments);
      state.commentCount = currentDanmu.length;
      await applyQueue(currentDanmu);
    } catch (error) {
      if (requestToken !== matchToken) return;
      state.status = "error";
      state.errorMessage = error instanceof Error ? error.message : String(error);
      console.error("弹幕加载失败", state.errorMessage);
      clearQueue();
    } finally {
      if (requestToken === matchToken) state.loading = false;
    }
  }

  async function autoMatch(episode?: string | null) {
    const target = episode ?? anime.fileData.activeEpisode;
    if (!target) {
      resetPool("idle");
      return;
    }
    if (anime.bgmID == null) {
      resetPool("unavailable", "no_bangumi");
      return;
    }

    const token = ++matchToken;
    resetPool("matching");
    try {
      const response = await api.get("/v2/anime/danmaku/match", {
        params: { id: anime.laID, episode: target },
        noCatch: true,
      });
      if (token !== matchToken) return;

      const result: DanmakuMatchResult = response.data.data;
      state.configured = result.configured;
      if (result.available && result.pool) {
        state.pool = { ...result.pool };
        state.status = "ready";
        state.reason = undefined;
        await loadComments(
          result.pool.animeId,
          result.pool.episodeId,
          result.pool.token,
          token
        );
      } else {
        resetPool(result.configured ? "unavailable" : "idle", result.reason);
        state.errorMessage = result.errorMessage ?? "";
      }
    } catch (error) {
      if (token !== matchToken) return;
      state.status = "error";
      state.errorMessage = error instanceof Error ? error.message : String(error);
      clearQueue();
    }
  }

  /** 手动选择弹幕池（二级菜单） */
  async function loadPools(search?: string) {
    poolsLoading.value = true;
    try {
      const response = await api.get("/v2/anime/danmaku/pools", {
        params: { id: anime.laID, keyword: search || undefined },
        noCatch: true,
      });
      const result: DanmakuPoolListResult = response.data.data;
      pools.value = result.pools ?? [];
      matchedAnimeId.value = result.matchedAnimeId ?? null;
      state.configured = result.configured;
    } catch (error) {
      anime.notifyError(
        `弹幕池查询失败: ${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      poolsLoading.value = false;
    }
  }

  async function selectPool(pool: DanmakuPool, episodeId: string) {
    const episode = pool.episodes.find((item) => item.episodeId === episodeId);
    const token = ++matchToken;
    state.pool = {
      animeId: pool.animeId,
      animeTitle: pool.animeTitle,
      episodeId,
      episodeNumber: episode?.episodeNumber ?? "",
      episodeTitle: episode?.episodeTitle ?? "",
      token: pool.token,
    };
    state.status = "ready";
    state.reason = undefined;
    state.commentCount = 0;
    await loadComments(pool.animeId, episodeId, pool.token, token);
  }

  function bindPlayer(instance: unknown) {
    const art = instance as ArtplayerWithDanmaku | null;
    if (!art?.on) return;
    art.on("artplayerPluginDanmuku:show", () => {
      enabled.value = true;
    });
    art.on("artplayerPluginDanmuku:hide", () => {
      enabled.value = false;
    });

    const target = getPlugin(instance);
    if (!target) return;
    // 播放器实例重建后回放已加载的弹幕
    if (currentDanmu.length) void applyQueue(currentDanmu);
    if (enabled.value) target.show();
    else target.hide();
  }

  // 开关变化时同步到播放器（播放器控制栏切换会通过事件回写 enabled）
  watch(enabled, (value) => {
    const target = plugin();
    if (!target) return;
    if (value && target.isHide) target.show();
    if (!value && !target.isHide) target.hide();
  });

  // 播放器就绪后绑定事件
  watch(
    () => anime.artInstance,
    (instance) => {
      if (instance) bindPlayer(instance);
    },
    { immediate: true }
  );

  // 剧集 / 番剧变化时自动匹配（防抖避免快速切集时的无效请求）
  watchDebounced(
    [() => anime.bgmID, () => anime.fileData.activeEpisode],
    ([bgmID, episode]) => {
      if (bgmID == null && anime.laID) {
        resetPool("unavailable", "no_bangumi");
        return;
      }
      if (episode) autoMatch(episode);
      else resetPool("idle");
    },
    { immediate: true, debounce: 300 }
  );

  function $reset() {
    matchToken++;
    state.configured = true;
    resetPool("idle");
    pools.value = [];
    matchedAnimeId.value = null;
    keyword.value = "";
  }

  return reactive({
    enabled,
    state,
    pools,
    poolsLoading,
    matchedAnimeId,
    keyword,
    autoMatch,
    loadPools,
    selectPool,
    $reset,
  });
}

/** useDanmaku 的返回契约，供页面与子组件引用 */
export type DanmakuStore = ReturnType<typeof useDanmaku>;
