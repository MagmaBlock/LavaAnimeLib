import { toRaw } from "vue";
import { useLocalStorage, watchDebounced } from "@vueuse/core";
import type {
  DanmakuComment,
  DanmakuCommentResult,
  DanmakuMatchResult,
  DanmakuPoolCandidate,
  DanmakuPoolEpisode,
  DanmakuPoolEpisodesResult,
  DanmakuPoolListResult,
  DanmakuPoolRef,
  DanmakuUnavailableReason,
} from "@lavaanime/shared";
import type { Danmu, Result as DanmakuPlugin } from "artplayer-plugin-danmuku";
import type { AnimeStore } from "./anime";

export type DanmakuStatus = "idle" | "matching" | "ready" | "unavailable" | "error";

export interface DanmakuState {
  /** 服务端是否已配置弹幕源 */
  configured: boolean;
  /** 服务端弹幕总开关（与用户本地开关独立） */
  enabled: boolean;
  status: DanmakuStatus;
  reason: DanmakuUnavailableReason | null;
  errorMessage: string | null;
  pool: DanmakuPoolRef | null;
  commentCount: number;
  loading: boolean;
}

function getErrorMessage(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { message?: unknown } } })?.response
    ?.data;
  if (typeof data?.message === "string" && data.message.trim()) {
    return data.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function isEpisodeExpiredError(error: unknown): boolean {
  const data = (error as { response?: { data?: { message?: unknown } } })?.response
    ?.data;
  return data?.message === "DANMAKU_EPISODE_EXPIRED";
}

function toPluginDanmu(comment: DanmakuComment): Danmu {
  return {
    text: comment.text,
    mode: comment.mode,
    color: comment.color,
    time: comment.time,
  };
}

/**
 * 播放页弹幕状态机：
 * - 仅当番剧绑定了 Bangumi（anime.bgmID != null）时触发自动匹配，其余番剧不请求接口；
 * - 本地开关持久化在 localStorage("danmakuEnabled")，并与 artplayer-plugin-danmuku 的
 *   show/hide 事件双向同步；
 * - 队列应用采用 config({ danmuku }) + 无参 load()，替换而非追加；
 * - 上游剧集失效（DANMAKU_EPISODE_EXPIRED）自动重新匹配一次，防止死循环。
 */
export function useDanmaku(anime: AnimeStore) {
  const enabled = useLocalStorage("danmakuEnabled", true);

  const state = reactive<DanmakuState>({
    configured: false,
    enabled: true,
    status: "idle",
    reason: null,
    errorMessage: null,
    pool: null,
    commentCount: 0,
    loading: false,
  });

  const pools = ref<DanmakuPoolCandidate[]>([]);
  const poolsLoading = ref(false);
  const poolsError = ref<string | null>(null);
  const matchedAnimeId = ref<string | null>(null);
  const suggestedAnimeId = ref<string | null>(null);
  const poolsKeyword = ref<string | null>(null);

  const expandedAnimeId = ref<string | null>(null);
  const episodes = ref<DanmakuPoolEpisode[]>([]);
  const episodesAnimeTitle = ref("");
  const matchedEpisodeId = ref<string | null>(null);
  const episodesLoading = ref(false);
  const episodesError = ref<string | null>(null);

  const currentComments = ref<DanmakuComment[]>([]);

  let matchSeq = 0;
  let poolsSeq = 0;
  let episodesSeq = 0;
  let boundArt: any = null;

  function getPlugin(): DanmakuPlugin | null {
    const art = toRaw(anime.artInstance as any);
    if (!art) return null;
    const plugin = art.plugins?.artplayerPluginDanmuku;
    return plugin ? (toRaw(plugin) as DanmakuPlugin) : null;
  }

  function applyDanmuQueue(comments: DanmakuComment[]) {
    currentComments.value = comments;
    const plugin = getPlugin();
    if (!plugin) return;
    try {
      plugin.config({ danmuku: comments.map(toPluginDanmu) });
      const loadResult = plugin.load();
      if (loadResult && typeof loadResult.catch === "function") {
        loadResult.catch(() => {
          /* 插件加载失败不阻塞播放，状态由页面错误提示兜底 */
        });
      }
    } catch {
      /* 插件异常不向前端抛错 */
    }
  }

  function applyVisibility() {
    const plugin = getPlugin();
    if (!plugin) return;
    try {
      if (enabled.value) plugin.show();
      else plugin.hide();
    } catch {
      /* ignore */
    }
  }

  function onPluginShow() {
    if (!enabled.value) enabled.value = true;
  }

  function onPluginHide() {
    if (enabled.value) enabled.value = false;
  }

  function bindArtInstance(art: any) {
    if (boundArt === art) return;
    if (boundArt) {
      try {
        boundArt.off?.("artplayerPluginDanmuku:show", onPluginShow);
        boundArt.off?.("artplayerPluginDanmuku:hide", onPluginHide);
      } catch {
        /* ignore */
      }
    }
    boundArt = art;
    if (!art) return;
    try {
      art.on?.("artplayerPluginDanmuku:show", onPluginShow);
      art.on?.("artplayerPluginDanmuku:hide", onPluginHide);
    } catch {
      /* ignore */
    }
    applyVisibility();
    if (currentComments.value.length > 0) {
      applyDanmuQueue(currentComments.value);
    }
  }

  watch(
    () => anime.artInstance,
    (art) => {
      bindArtInstance(art);
    },
    { immediate: true },
  );

  watch(enabled, (value) => {
    const plugin = getPlugin();
    if (!plugin) return;
    try {
      if (value) plugin.show();
      else plugin.hide();
    } catch {
      /* ignore */
    }
  });

  function resetEpisodeState() {
    state.pool = null;
    state.commentCount = 0;
    state.reason = null;
    state.errorMessage = null;
    state.status = "idle";
    state.loading = false;
    applyDanmuQueue([]);
  }

  function resetPoolPanel() {
    pools.value = [];
    poolsLoading.value = false;
    poolsError.value = null;
    matchedAnimeId.value = null;
    suggestedAnimeId.value = null;
    poolsKeyword.value = null;
    expandedAnimeId.value = null;
    episodes.value = [];
    episodesAnimeTitle.value = "";
    matchedEpisodeId.value = null;
    episodesLoading.value = false;
    episodesError.value = null;
  }

  async function loadComments(
    pool: DanmakuPoolRef,
    episodeForRetry: string,
    isRetry: boolean,
    seq: number,
  ): Promise<void> {
    state.loading = true;
    try {
      const result = await api.get("/v2/anime/danmaku/comment", {
        params: {
          id: anime.laID,
          animeId: pool.animeId,
          episodeId: pool.episodeId,
          token: pool.token,
        },
        noCatch: true,
      });
      if (seq !== matchSeq) return;
      const data = result.data?.data as DanmakuCommentResult | undefined;
      if (!data) throw new Error("弹幕数据响应异常");
      const comments = Array.isArray(data.comments) ? data.comments : [];
      state.pool = pool;
      state.commentCount = data.count ?? comments.length;
      state.status = "ready";
      state.loading = false;
      state.errorMessage = null;
      state.reason = null;
      applyDanmuQueue(comments);
    } catch (error) {
      if (seq !== matchSeq) return;
      if (isEpisodeExpiredError(error) && !isRetry) {
        // danmu_api 重启导致 episodeId 漂移：自动重新匹配一次，仍失败则停止
        await autoMatch(episodeForRetry, true);
        return;
      }
      state.status = "error";
      state.loading = false;
      state.errorMessage = getErrorMessage(
        error,
        isEpisodeExpiredError(error)
          ? "弹幕源已失效，请重新自动匹配或手动换源"
          : "弹幕加载失败",
      );
      applyDanmuQueue([]);
    }
  }

  async function autoMatch(
    episodeArg?: string | null,
    isRetry = false,
  ): Promise<void> {
    const episode = String(episodeArg ?? anime.fileData.activeEpisode ?? "").trim();
    const laID = anime.laID;

    // 保守策略：未绑定 Bangumi 的番剧完全不触发自动匹配（不发请求）
    if (!laID || anime.bgmID == null || !episode) {
      matchSeq += 1;
      resetEpisodeState();
      return;
    }

    const seq = ++matchSeq;
    state.status = "matching";
    state.loading = true;
    state.pool = null;
    state.commentCount = 0;
    state.reason = null;
    state.errorMessage = null;
    applyDanmuQueue([]);

    try {
      const result = await api.get("/v2/anime/danmaku/match", {
        params: { id: laID, episode },
        noCatch: true,
      });
      if (seq !== matchSeq) return;
      const data = result.data?.data as DanmakuMatchResult | undefined;
      if (!data) throw new Error("弹幕匹配响应异常");

      state.configured = Boolean(data.configured);
      state.enabled = data.enabled !== false;
      state.reason = data.reason ?? null;
      state.errorMessage = data.errorMessage ?? null;

      if (!data.available || !data.pool) {
        state.pool = null;
        state.commentCount = 0;
        state.status = "unavailable";
        state.loading = false;
        applyDanmuQueue([]);
        return;
      }

      state.pool = data.pool;
      await loadComments(data.pool, episode, isRetry, seq);
    } catch (error) {
      if (seq !== matchSeq) return;
      state.status = "error";
      state.loading = false;
      state.errorMessage = getErrorMessage(error, "弹幕匹配失败");
    }
  }

  async function loadPools(keyword?: string): Promise<void> {
    const laID = anime.laID;
    if (!laID || anime.bgmID == null) {
      pools.value = [];
      poolsError.value = null;
      return;
    }
    const seq = ++poolsSeq;
    poolsLoading.value = true;
    poolsError.value = null;
    try {
      const trimmed = keyword?.trim() || undefined;
      const result = await api.get("/v2/anime/danmaku/pools", {
        params: { id: laID, keyword: trimmed },
        noCatch: true,
      });
      if (seq !== poolsSeq) return;
      const data = result.data?.data as DanmakuPoolListResult | undefined;
      if (!data) throw new Error("弹幕库搜索响应异常");
      pools.value = Array.isArray(data.pools) ? data.pools : [];
      matchedAnimeId.value = data.matchedAnimeId ?? null;
      suggestedAnimeId.value = data.suggestedAnimeId ?? null;
      poolsKeyword.value = data.keyword ?? trimmed ?? null;
      state.configured = Boolean(data.configured);
      state.enabled = data.enabled !== false;
    } catch (error) {
      if (seq !== poolsSeq) return;
      pools.value = [];
      matchedAnimeId.value = null;
      suggestedAnimeId.value = null;
      poolsError.value = getErrorMessage(error, "搜索弹幕库失败");
    } finally {
      if (seq === poolsSeq) poolsLoading.value = false;
    }
  }

  async function loadEpisodes(animeId: string): Promise<void> {
    if (!animeId || anime.bgmID == null) return;
    if (
      expandedAnimeId.value === animeId &&
      !episodesError.value &&
      episodes.value.length > 0
    ) {
      expandedAnimeId.value = null;
      return;
    }
    const seq = ++episodesSeq;
    expandedAnimeId.value = animeId;
    episodes.value = [];
    episodesAnimeTitle.value = "";
    matchedEpisodeId.value = null;
    episodesError.value = null;
    episodesLoading.value = true;
    try {
      const activeEpisode = anime.fileData.activeEpisode ?? undefined;
      const result = await api.get("/v2/anime/danmaku/pool-episodes", {
        params: { id: anime.laID, animeId, episode: activeEpisode },
        noCatch: true,
      });
      if (seq !== episodesSeq) return;
      const data = result.data?.data as DanmakuPoolEpisodesResult | undefined;
      if (!data) throw new Error("剧集列表响应异常");
      episodes.value = Array.isArray(data.episodes) ? data.episodes : [];
      episodesAnimeTitle.value = data.animeTitle ?? "";
      matchedEpisodeId.value = data.matchedEpisodeId ?? null;
    } catch (error) {
      if (seq !== episodesSeq) return;
      episodesError.value = getErrorMessage(error, "加载剧集列表失败");
    } finally {
      if (seq === episodesSeq) episodesLoading.value = false;
    }
  }

  async function selectEpisode(
    pool: DanmakuPoolCandidate,
    episode: DanmakuPoolEpisode,
  ): Promise<void> {
    const episodeRef: DanmakuPoolRef = {
      animeId: pool.animeId,
      animeTitle: pool.title || pool.animeTitle,
      source: pool.source,
      episodeId: episode.episodeId,
      episodeNumber: episode.episodeNumber,
      episodeTitle: episode.episodeTitle,
      token: episode.token,
    };
    const seq = ++matchSeq;
    state.pool = episodeRef;
    state.commentCount = 0;
    state.status = "matching";
    state.loading = true;
    state.reason = null;
    state.errorMessage = null;
    applyDanmuQueue([]);
    await loadComments(
      episodeRef,
      anime.fileData.activeEpisode ?? "",
      false,
      seq,
    );
  }

  // 番剧 / 剧集切换：防抖合并，避免初始化过程中重复请求
  watchDebounced(
    [() => anime.laID, () => anime.bgmID, () => anime.fileData.activeEpisode],
    ([laID, bgmID, episode], oldValues) => {
      const [oldLaID, oldBgmID] = oldValues ?? [0, null];
      if (oldLaID !== laID || oldBgmID !== bgmID) {
        poolsSeq += 1;
        episodesSeq += 1;
        resetPoolPanel();
      }
      if (!laID || bgmID == null || !episode) {
        matchSeq += 1;
        state.configured = false;
        resetEpisodeState();
        return;
      }
      void autoMatch(episode, false);
    },
    { immediate: true, debounce: 300 },
  );

  function $reset() {
    matchSeq += 1;
    poolsSeq += 1;
    episodesSeq += 1;
    state.configured = false;
    state.enabled = true;
    state.status = "idle";
    state.reason = null;
    state.errorMessage = null;
    state.pool = null;
    state.commentCount = 0;
    state.loading = false;
    resetPoolPanel();
    applyDanmuQueue([]);
  }

  return reactive({
    enabled,
    state,
    pools,
    poolsLoading,
    poolsError,
    matchedAnimeId,
    suggestedAnimeId,
    poolsKeyword,
    expandedAnimeId,
    episodes,
    episodesAnimeTitle,
    matchedEpisodeId,
    episodesLoading,
    episodesError,
    currentComments,
    autoMatch,
    loadPools,
    loadEpisodes,
    selectEpisode,
    $reset,
  });
}

export type DanmakuStore = ReturnType<typeof useDanmaku>;
