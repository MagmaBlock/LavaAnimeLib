<script setup>
import { breakpointsTailwind, useBreakpoints } from "@vueuse/core";
import { useMessage } from "naive-ui";

const anime = useAnime();
const danmaku = useDanmaku(anime);
const message = useMessage();
const background = useBackground();

anime.notifyError = message.error;
anime.notifySuccess = message.success;
anime.notifyInfo = message.info;

const route = useRoute();
const router = useRouter();

const breakpoints = useBreakpoints(breakpointsTailwind);

const buildPage = () => {
  anime.buildPage(route.params.la, route.query.episode);
};

// 监听路由来重建界面
watch(
  () => route.params.la,
  () => {
    if (route.name != "anime-la") return;
    anime.$reset();
    danmaku.$reset();
    buildPage();
  },
  { immediate: true }
);

// 集数监控更改路由查询参数：切集 / 切片源只改写当前播放页 query，统一用 replace，
// 避免连看多集后在历史栈里一集一集往回倒（系统返回键一步回到上一级页面）。
watch(
  () => anime.fileData.activeEpisode,
  () => {
    if (anime.fileData.activeEpisode) {
      router.replace({
        query: { ...route.query, episode: anime.fileData.activeEpisode },
      });
    } else {
      router.replace({ query: { ...route.query, episode: undefined } });
    }
  }
);

// title 显示
useHead({
  title: computed(() => {
    if (anime.state.animeData.isLoading) {
      return "加载中...";
    } else if (
      anime.animeData?.title &&
      !anime.activeFile?.parseResult?.episode
    ) {
      return `${anime.animeData?.title}`;
    } else if (
      anime.animeData?.title &&
      anime.activeFile?.parseResult?.episode
    ) {
      return `${anime.animeData?.title} 第${anime.activeFile.parseResult?.episode}话`;
    }
  }),
});

/**
 * 在线状态：把当前播放的番剧 / 集数 / 进度同步给全局心跳。
 * 不改 Player.vue，只在页面层监听 Artplayer 事件。
 */
const presence = usePresence();
let presenceUnbind = null;

const buildPresencePlayback = () => {
  if (route.query?.noReport) return null;

  const art = anime.artInstance;
  const file = anime.activeFile;
  const animeId = Number(anime.laID);

  if (!art || !file || !Number.isInteger(animeId) || animeId <= 0) return null;

  return {
    animeId,
    episode: anime.fileData.activeEpisode ?? file.parseResult?.episode ?? null,
    fileName: file.name ?? null,
    currentTime: Number.isFinite(art.currentTime) ? art.currentTime : null,
    duration: Number.isFinite(art.duration) ? art.duration : null,
    playing: art.video ? !art.video.paused : false,
  };
};

const syncPresencePlayback = () => {
  presence.setPlayback(buildPresencePlayback());
};

// 心跳发送前会回调这里，保证 currentTime 是最新进度
presence.setPlaybackProvider(buildPresencePlayback);

watch(
  () => anime.artInstance,
  (art) => {
    presenceUnbind?.();
    presenceUnbind = null;

    if (!art) {
      presence.clearPlayback();
      return;
    }

    const handler = () => syncPresencePlayback();
    const events = [
      "video:play",
      "video:pause",
      "video:playing",
      "seek",
      "video:ended",
      "video:loadedmetadata",
    ];
    for (const event of events) art.on(event, handler);

    presenceUnbind = () => {
      for (const event of events) art.off(event, handler);
    };

    syncPresencePlayback();
  },
  { immediate: true }
);

watch(
  [() => anime.laID, () => anime.fileData.activeEpisode, () => anime.activeFile?.name],
  () => syncPresencePlayback()
);

/**
 * 背景图相关
 */
// 监听 poster 变化
watch(() => anime.animeData?.images?.poster, refreshBackground);
// 监听断点变化
watch(breakpoints.greaterOrEqual("sm"), refreshBackground, { immediate: true });
// 刷新背景
function refreshBackground() {
  if (anime.animeData?.images?.poster) {
    if (breakpoints.isGreaterOrEqual("sm") == true) {
      // 启用背景
      background.setBackground(
        anime.animeData.images.poster,
        "blur-3xl opacity-50"
      );
    } else {
      background.setEnable(false);
    }
  }
}
// 监听离开界面，解除背景
onUnmounted(() => {
  danmaku.$reset();
  background.resetBackground();
  presenceUnbind?.();
  presenceUnbind = null;
  presence.clearPlaybackProvider(buildPresencePlayback);
  presence.clearPlayback();
});

const isMobileOpenDetails = ref(false);

useCloseWatcher(
  () => isMobileOpenDetails.value,
  () => {
    isMobileOpenDetails.value = false;
  },
);

const notice = computed(() => {
  const fileList = anime.fileData?.fileList;
  if (Array.isArray(fileList) && fileList.length > 0) {
    const noticeFile = fileList.find((file) => {
      return file?.name && typeof file.name === 'string' && file.name.endsWith(".notice");
    });
    if (noticeFile?.name) {
      return noticeFile.name.replace(/\.notice$/, "");
    }
  }
  return null;
});
</script>

<template>
  <ContainerPage width="default">
    <DevOnly>
      <AnimeDevTool :la-i-d="anime.laID" class="sm:mb-4" />
    </DevOnly>
    <AnimeAdminTool v-model:show="anime.showAdminTools" :anime-data="{ name: anime.animeData?.name, name_cn: anime.animeData?.name_cn, index: anime.animeData?.index, infobox: anime.animeData?.infobox }" />
    <UniModal
      v-model:show="anime.isFileBrowserOpen"
      size="xl"
      :max-width="1024"
      title="链接复制工具"
    >
      <AnimeFileBrowser :file-list="anime.fileData.fileList" :is-loading="anime.state.fileData.isLoading" :allow-download="!anime.preferredDrive?.description?.includes('请勿下载')" :resolve-file-url="(idx) => anime.resolveFileUrl(idx)" />
    </UniModal>

    <!-- 正常加载视图 -->
    <AnimePageBody
      v-if="anime.state.animeData.errorCode == null"
      :anime="anime"
      :danmaku="danmaku"
      :notice="notice"
      @open-mobile-details="isMobileOpenDetails = true"
    />

    <!-- 移动端 MetaCard Drawer -->
    <NDrawer
      v-model:show="isMobileOpenDetails"
      :default-height="502"
      placement="bottom"
      resizable
    >
      <NDrawerContent
        :closable="true"
        title="详情"
        body-content-style="padding: 0px;"
      >
        <AnimeMetaCard
          v-model:show-admin-tools="anime.showAdminTools"
          :la-i-d="anime.laID"
          :is-loading="anime.state.animeData.isLoading"
          :bgm-i-d="anime.bgmID"
          :episode-name="anime.getColorEgg?.episodeName"
          :active-episode="anime.fileData.activeEpisode"
          :anime-data="anime.animeData"
          :follow-label-add="anime.getColorEgg?.follow?.add"
          :follow-label-remove="anime.getColorEgg?.follow?.remove"
        />
      </NDrawerContent>
    </NDrawer>

    <!-- 404 / 加载失败：保留手机端返回圆钮兜底 -->
    <div
      v-if="anime.state.animeData.errorCode == 404"
      class="w-full grid place-content-center mt-16"
    >
      <NResult
        status="404"
        title="404 资源不存在"
        :description="anime.state.animeData.errorMessage ?? '未知错误'"
        class="w-fit p-10 rounded-xs"
      />
    </div>
    <AnimePlayerMobileBack
      v-if="anime.state.animeData.errorCode != null"
      floating
      force-visible
      fallback="/"
    />
  </ContainerPage>
</template>
