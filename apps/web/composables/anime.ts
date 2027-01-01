import { useLocalStorage, useStorage } from "@vueuse/core";
import axios from "axios";
import type Artplayer from "artplayer";
import { WATCH_DONE_RATIO } from "@lavaanime/shared";
import type {
  DriveListResult,
  AnimeDetail,
  FileParseResult,
  AnimeFileItem,
  FileProbeMeta,
} from "@lavaanime/shared";
import { episodeNumbersMatch } from "~/utils/episode-number";
import {
  createBrowserEnvironment,
  evaluateMediaCapability,
  type MediaCapabilityResult,
} from "./media-capability";
import {
  createProbeRequestGuard,
  deriveProbeUiState,
  type ProbeUiState,
} from "./probe-playback";
import {
  buildSubtitleTracks,
  detectSubtitleLanguage,
  isTrackForVideo,
  selectAutoSubtitle,
} from "./subtitle-selection";
import { decodeSubtitleBuffer } from "./subtitle-encoding";
import { detectSubtitleFormat } from "./subtitle-format";
import {
  clearAnimePreference,
  createDefaultSubtitlePreference,
  getEnabledPreference,
  getGroupPreference,
  languagePreferenceFromTrack,
  setEnabledPreference,
  setGroupPreference,
  setLanguagePreference,
} from "./subtitle-preference";
import type {
  LocalSubtitle,
  SubtitleControllerState,
  SubtitlePreference,
  SubtitleStatus,
  SubtitleTrack,
} from "./subtitle-types";

export type ParseResult = FileParseResult;
export type FileData = Array<AnimeFileItem>;
export type AnimeData = AnimeDetail;
export type DriveData = DriveListResult;

export type AnimeStore = ReturnType<typeof useAnime>;

export function useAnime() {
  // ========== STATE ==========
  const laID = ref(0);

  const state = reactive({
    animeData: {
      isLoading: true,
      errorCode: null as number | null,
      errorMessage: null as string | null,
    },
    driveData: {
      isLoading: true,
      errorCode: null as number | null,
      errorMessage: null as string | null,
    },
    fileData: {
      isLoading: true,
      errorCode: null as number | null,
      errorMessage: null as string | null,
    },
  });

  const animeData = ref<AnimeData | null>(null);
  const driveData = ref<DriveData | null>(null);
  const preferredEndpointId = ref<number | null>(null);

  const myDrive = useStorage("myDrive", {
    rememberMyChoice: false,
    selectedDrive: null as string | null,
    selectedEndpoints: {} as Record<string, number>,
  });

  const fileData = reactive({
    activeEpisode: null as string | null,
    activeFileIndex: null as number | null,
    fileList: [] as FileData,
    actualDriveId: null as string | null,
    actualEndpointId: null as number | null,
  });

  const subtitleData = reactive({
    enabled: true,
    activeTrackId: null as string | null,
    localSubtitle: null as LocalSubtitle | null,
    offset: 0,
    retryToken: 0,
    status: "idle" as SubtitleStatus,
    error: null as string | null,
    manualOverride: false,
    autoReason: null as string | null,
  });

  const subtitlePreference = useStorage<SubtitlePreference>(
    "subtitlePreference",
    createDefaultSubtitlePreference(),
  );

  const artInstance = ref<Artplayer | null>(null);
  const showArtPlayer = ref(false);
  const showAdminTools = ref(false);
  const ascOrder = useLocalStorage("AnimeFileAscOrder", true);

  const colorEgg = ref([
    {
      bgmID: 484761,
      episodeName: "头",
      follow: {
        add: "加入小鹿部",
        remove: "逃不掉了",
      },
      fileList: {
        title: "鹿园",
      },
    },
  ]);

  const isFileBrowserOpen = ref(false);

  // notify 回调 — 页面注入以便 composable 与 UI 解耦
  const notifyError = ref<(msg: string) => void>(() => {});
  const notifySuccess = ref<(msg: string) => void>(() => {});
  const notifyInfo = ref<(msg: string, options?: { duration: number }) => void>(() => {});

  // ========== GETTERS ==========
  const bgmID = computed(() => {
    return animeData.value?.bgmID ?? null;
  });

  const activeFile = computed((): (FileData[number] & { parseResult: ParseResult }) | null => {
    if (fileData.activeFileIndex === null || fileData.fileList === null) return null;
    const file = fileData.fileList[fileData.activeFileIndex];
    return file ? { ...file, parseResult: file.parseResult } : null;
  });

  const isSingleEpisode = computed(() => {
    const anime = animeData.value;
    if (anime?.eps === 1 || anime?.total_episodes === 1) return true;
    if (!anime) {
      const videos = fileData.fileList.filter(
        (file) => file.parseResult?.extensionName?.type === "video",
      );
      return videos.length === 1;
    }
    return false;
  });

  const episodeStart = computed(() => {
    const value = animeData.value?.episode_start;
    return typeof value === "number" && Number.isInteger(value) && value > 1
      ? value
      : null;
  });

  const externalSubtitleTracks = computed(() =>
    buildSubtitleTracks(
      fileData.fileList,
      activeFile.value,
      subtitlePreference.value,
      {
        singleEpisode: isSingleEpisode.value,
        episodeStart: episodeStart.value,
      },
    ),
  );

  const localSubtitleTrack = computed<SubtitleTrack | null>(() => {
    const local = subtitleData.localSubtitle;
    if (!local) return null;
    const detected = detectSubtitleLanguage(local.name);
    return {
      id: "local",
      source: "local",
      name: local.name,
      displayName: local.name.replace(/\.[^.]+$/, ""),
      language: detected.language,
      languageLabel: detected.label,
      format: local.format,
      content: local.content,
    };
  });

  const subtitleTracks = computed<SubtitleTrack[]>(() => {
    const local = localSubtitleTrack.value;
    return local
      ? [local, ...externalSubtitleTracks.value]
      : externalSubtitleTracks.value;
  });

  const recommendedSubtitle = computed<SubtitleTrack | null>(() => {
    const video = activeFile.value;
    if (!video || video.parseResult?.extensionName?.type !== "video") return null;
    return selectAutoSubtitle({
      video,
      tracks: externalSubtitleTracks.value,
      preference: subtitlePreference.value,
      preferredGroup: getGroupPreference(subtitlePreference.value, laID.value),
      singleEpisode: isSingleEpisode.value,
      episodeStart: episodeStart.value,
    }).track;
  });

  const activeSubtitle = computed<SubtitleTrack | null>(() => {
    if (!subtitleData.enabled) return null;
    const video = activeFile.value;
    if (!video || video.parseResult?.extensionName?.type !== "video") return null;

    const track = subtitleTracks.value.find(
      (item) => item.id === subtitleData.activeTrackId,
    );
    if (!track) return null;
    if (track.source === "local") return track;
    if (subtitleData.manualOverride) return track;
    return isTrackForVideo(track, video, {
      singleEpisode: isSingleEpisode.value,
      episodeStart: episodeStart.value,
    })
      ? track
      : null;
  });

  const subtitleEpisodeLabel = computed(() => {
    const episode = activeFile.value?.parseResult?.episode;
    if (episode) return `第 ${episode} 话`;
    return isSingleEpisode.value ? "剧场版" : "无集数";
  });

  const subtitleController = computed<SubtitleControllerState>(() => ({
    tracks: subtitleTracks.value,
    activeTrackId: activeSubtitle.value?.id ?? null,
    enabled: subtitleData.enabled,
    status: subtitleData.status,
    error: subtitleData.error,
    offset: subtitleData.offset,
    retryToken: subtitleData.retryToken,
    recommendedTrackId: recommendedSubtitle.value?.id ?? null,
    episodeLabel: subtitleEpisodeLabel.value,
    singleEpisode: isSingleEpisode.value,
    localSubtitle: subtitleData.localSubtitle,
  }));

  watch(
    [
      () => animeData.value?.eps,
      () => animeData.value?.total_episodes,
      () => episodeStart.value,
    ],
    () => {
      if (!subtitleData.enabled) return;
      const video = activeFile.value;
      if (!video || video.parseResult?.extensionName?.type !== "video") return;

      const current = subtitleTracks.value.find(
        (track) => track.id === subtitleData.activeTrackId,
      );
      if (!current) {
        autoSubtitle("initial");
        return;
      }
      if (subtitleData.manualOverride || current.source === "local") return;
      if (
        !isTrackForVideo(current, video, {
          singleEpisode: isSingleEpisode.value,
          episodeStart: episodeStart.value,
        })
      ) {
        autoSubtitle("initial");
      }
    },
  );

  const preferredDrive = computed(() => {
    if (driveData.value === null) return null;
    if (myDrive.value.rememberMyChoice && myDrive.value.selectedDrive) {
      return driveData.value.list.find((drive) => {
        return myDrive.value.selectedDrive == drive.id;
      });
    } else if (myDrive.value.selectedDrive) {
      return driveData.value.list.find((drive) => {
        return myDrive.value.selectedDrive == drive.id;
      });
    } else {
      return driveData.value.list.find((drive) => {
        return driveData.value?.default == drive.id;
      });
    }
  });

  const preferredEndpoint = computed(() => {
    const drive = (function () {
      if (driveData.value === null) return null;
      if (myDrive.value.rememberMyChoice && myDrive.value.selectedDrive) {
        return driveData.value.list.find((drive) => {
          return myDrive.value.selectedDrive == drive.id;
        });
      } else if (myDrive.value.selectedDrive) {
        return driveData.value.list.find((drive) => {
          return myDrive.value.selectedDrive == drive.id;
        });
      } else {
        return driveData.value.list.find((drive) => {
          return driveData.value?.default == drive.id;
        });
      }
    })();
    if (!drive || !drive.endpoints?.length) return null;
    if (preferredEndpointId.value != null) {
      return drive.endpoints.find((ep) => ep.id === preferredEndpointId.value) ?? drive.endpoints[0];
    }
    const rememberedId = drive.id ? myDrive.value.selectedEndpoints[drive.id] : undefined;
    if (rememberedId != null) {
      return drive.endpoints.find((ep) => ep.id === rememberedId) ?? drive.endpoints[0];
    }
    return drive.endpoints[0];
  });

  const actualDrive = computed(() => {
    if (!fileData.actualDriveId || !driveData.value) return null;
    return driveData.value.list.find((d) => d.id === fileData.actualDriveId) ?? null;
  });

  const actualEndpoint = computed(() => {
    if (!fileData.actualEndpointId || !driveData.value) return null;
    for (const d of driveData.value.list) {
      const ep = d.endpoints?.find((e) => e.id === fileData.actualEndpointId);
      if (ep) return ep;
    }
    return null;
  });

  const actualDriveName = computed((): string | null => {
    return actualDrive.value?.name ?? null;
  });

  const actualEndpointName = computed((): string | null => {
    return actualEndpoint.value?.name ?? null;
  });

  const isFallback = computed((): boolean => {
    if (!fileData.actualDriveId || !driveData.value) return false;
    const preferredDriveId = preferredDrive.value?.id ?? null;
    const preferredEpId = preferredEndpoint.value?.id ?? null;
    return (
      fileData.actualDriveId !== preferredDriveId ||
      (fileData.actualEndpointId != null && fileData.actualEndpointId !== preferredEpId)
    );
  });

  const episodeList = computed(() => {
    if (fileData.fileList === null) return [];
    const result: { episode: string; list: typeof fileData.fileList }[] = [];
    for (const file of fileData.fileList) {
      if (
        file.type == "file" &&
        file.parseResult?.extensionName?.type == "video" &&
        file.parseResult?.episode
      ) {
        const thisEpObj = result.find(
          (ep) => ep.episode == file.parseResult?.episode
        );
        if (thisEpObj === undefined) {
          result.push({ episode: file.parseResult?.episode!, list: [file] });
        } else {
          thisEpObj.list.push(file);
        }
      }
    }
    result.sort((a, b) => {
      const aEp = String(a.episode);
      const bEp = String(b.episode);
      const [aInt, aFrac = "0"] = aEp.split(".");
      const [bInt, bFrac = "0"] = bEp.split(".");
      const aIntNum = parseInt(aInt);
      const bIntNum = parseInt(bInt);
      if (aIntNum !== bIntNum) {
        return aIntNum - bIntNum;
      }
      const aFracNum = parseInt(aFrac);
      const bFracNum = parseInt(bFrac);
      return aFracNum - bFracNum;
    });

    if (!ascOrder.value) result.reverse();
    return result;
  });

  const noEpisodeList = computed(() => {
    if (fileData.fileList === null) return [] as FileData;
    const result = fileData.fileList.filter((file) => {
      return (
        file.type == "file" &&
        file.parseResult?.extensionName?.type == "video" &&
        !file.parseResult?.episode
      );
    });
    if (!ascOrder.value) result.reverse();
    return result;
  });

  const musicList = computed(() => {
    if (fileData.fileList === null) return [] as FileData;
    const result = fileData.fileList.filter((file) => {
      return (
        file.type == "file" &&
        file.parseResult?.extensionName?.type == "music"
      );
    });
    if (!ascOrder.value) result.reverse();
    return result;
  });

  const otherList = computed(() => {
    if (fileData.fileList === null) return [] as FileData;
    const result = fileData.fileList.filter((file) => {
      return (
        file.type == "file" &&
        !["video", "music"].includes(file.parseResult.extensionName.type)
      );
    });
    if (!ascOrder.value) result.reverse();
    return result;
  });

  const episodeListFind = computed(() => {
    return (episode: string) => {
      return episodeList.value?.find((epObj) => {
        return epObj.episode == episode;
      });
    };
  });

  const mediaCapability = ref<MediaCapabilityResult | null>(null);
  const probeUiState = ref<ProbeUiState>("idle");
  const capabilityGuard = createProbeRequestGuard();

  const probeRequests = new WeakMap<
    AnimeFileItem,
    { driveId: string; generation: number; pending: boolean }
  >();
  const probeRequestVersion = ref(0);

  watch(
    () => [
      fileData.activeFileIndex,
      activeFile.value?.name,
      activeFile.value?.probeMeta,
      activeFile.value?.parseResult?.noBrowser,
      activeFile.value?.parseResult?.videoQuality,
      probeRequestVersion.value,
    ],
    async () => {
      const token = capabilityGuard.begin();
      const file = activeFile.value;
      if (!file || file.parseResult?.extensionName?.type !== "video") {
        probeUiState.value = "idle";
        mediaCapability.value = null;
        return;
      }

      const request = probeRequests.get(file);
      const state = deriveProbeUiState(file.probeMeta ?? null, request?.pending ?? false);
      probeUiState.value = state;

      const result = await evaluateMediaCapability(
        {
          probe: file.probeMeta ?? null,
          fileName: file.name,
          noBrowser: file.parseResult?.noBrowser,
          qualityText: (file.parseResult?.videoQuality ?? [])
            .map((quality) => quality.result)
            .join(" "),
          probePending: state === "probing",
        },
        createBrowserEnvironment()
      );
      if (capabilityGuard.isCurrent(token)) {
        mediaCapability.value = result;
      }
    },
    { immediate: true }
  );

  const isNoBrowser = computed((): boolean => {
    const capability = mediaCapability.value;
    if (!capability) return false;
    return capability.verdict === "unsupported" || !!capability.audioWarning;
  });

  const alternativeSource = computed((): { index: number; name: string } | null => {
    const current = activeFile.value;
    const episode = current?.parseResult?.episode;
    if (!current || !episode || fileData.activeFileIndex === null) return null;

    const env = createBrowserEnvironment();
    const index = fileData.fileList.findIndex((file, fileIndex) => {
      if (fileIndex === fileData.activeFileIndex) return false;
      if (file.type !== "file" || file.parseResult?.extensionName?.type !== "video") return false;
      if (file.parseResult?.episode !== episode) return false;
      if (file.parseResult?.noBrowser === true) return false;
      if (
        (env.isSafari || env.isIOS) &&
        file.parseResult?.extensionName?.raw?.toLowerCase() === "mkv"
      ) {
        return false;
      }
      return true;
    });

    if (index === -1) return null;
    return { index, name: fileData.fileList[index].name };
  });

  async function switchToAlternativeSource() {
    const alternative = alternativeSource.value;
    if (!alternative) return;
    await selectAndPlayVideo(alternative.index);
  }

  const findNextEpisode = computed(() => {
    return (episode?: string) => {
      const currentEpisode = episode || fileData.activeEpisode;
      if (!currentEpisode) return undefined;

      const currentIndex =
        episodeList.value?.findIndex((findEp) => {
          return findEp.episode == currentEpisode;
        }) ?? -1;

      if (currentIndex === -1 || !episodeList.value) return undefined;

      const nextEpisode = episodeList.value[currentIndex + 1]?.episode;
      return nextEpisode;
    };
  });

  const getColorEgg = computed(() => {
    return colorEgg.value.find((egg) => egg.bgmID === animeData.value?.bgmID);
  });

  // ========== ACTIONS ==========
  async function buildPage(laIDStr: string, forceEpisode: string | null) {
    laID.value = parseInt(laIDStr);
    subtitleData.enabled = getEnabledPreference(
      subtitlePreference.value,
      laID.value,
    );
    subtitleData.activeTrackId = null;
    subtitleData.localSubtitle = null;
    subtitleData.offset = 0;
    subtitleData.retryToken = 0;
    subtitleData.status = "idle";
    subtitleData.error = null;
    subtitleData.manualOverride = false;
    subtitleData.autoReason = null;
    getAnimeData(laIDStr);
    (async () => {
      await getDriveData();
      await getAggregatedFileData(laID.value);
      if (forceEpisode) {
        try {
          return await changeEpisodeAutoHistory(forceEpisode);
        } catch (error) {
          if (error == "episodeNotFound")
            notifyError.value(
              `第 ${forceEpisode} 话不存在, 按正常情况播放`
            );
        }
      }
      await autoPlay();
    })();
  }

  async function getAnimeData(laIDStr: string) {
    state.animeData = {
      isLoading: true,
      errorCode: null,
      errorMessage: null,
    };
    animeData.value = {
      id: 0,
      index: { year: "", type: "", name: "" },
      views: 0,
      title: "",
      type: { bdrip: false, nsfw: false },
      images: { large: "", common: "", medium: "", small: "", grid: "", poster: "" },
      deleted: false,
      name: "",
      name_cn: "",
      summary: "",
      nsfw: false,
      locked: false,
      platform: "",
      meta_tags: [],
      volumes: 0,
      eps: 0,
      series: false,
      total_episodes: 0,
      rating: {
        rank: 0,
        total: 0,
        count: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0, "7": 0, "8": 0, "9": 0, "10": 0 },
        score: 0,
      },
      collection: { wish: 0, collect: 0, doing: 0, on_hold: 0, dropped: 0 },
      tags: [],
      relations: [],
      characters: [],
    };

    try {
      const result = await api.get("/v2/anime/get", {
        params: { id: laIDStr, full: true },
      });
      animeData.value = result.data.data;
    } catch (error: any) {
      console.error("获取信息时发生", error, "错误");
      state.animeData.errorCode = error.response?.status;
      state.animeData.errorMessage = error.response?.data?.message;
    } finally {
      state.animeData.isLoading = false;
    }
  }

  async function getDriveData() {
    state.driveData = {
      isLoading: true,
      errorCode: null,
      errorMessage: null,
    };
    driveData.value = {
      default: "",
      list: [],
    };
    try {
      const result = await api.get("/v2/drive/all");
      driveData.value = result.data.data;
      if (!myDrive.value.rememberMyChoice) {
        myDrive.value.selectedDrive = null;
      }
    } catch (error: any) {
      console.error("获取存储节点信息时发生", error, "错误");
      state.driveData.errorCode = error.response?.status;
      state.driveData.errorMessage = error.response?.data?.message;
    } finally {
      state.driveData.isLoading = false;
    }
  }

  async function getAggregatedFileData(laIDNum: number) {
    showArtPlayer.value = false;
    fileData.activeEpisode = null;
    fileData.activeFileIndex = null;
    fileData.fileList = [];
    fileData.actualDriveId = null;
    fileData.actualEndpointId = null;
    // 文件列表重载后 external 索引会失效；本地字幕内容仍可继续使用。
    subtitleData.activeTrackId = subtitleData.localSubtitle ? "local" : null;
    subtitleData.manualOverride = !!subtitleData.localSubtitle;
    subtitleData.status = "idle";
    subtitleData.error = null;
    state.fileData = {
      isLoading: true,
      errorCode: null,
      errorMessage: null,
    };
    try {
      const result = await api.get("/v2/anime/file", {
        params: { id: laIDNum },
      });
      const rawList = result.data.data as Array<Record<string, unknown>>;
      fileData.fileList = rawList.map((item: Record<string, unknown>) => ({
        name: (item.name as string) ?? "",
        size: (item.size as number) ?? 0,
        updated: (item.modified as string) ?? "",
        driver: "",
        thumbnail: "",
        type: (item.type as string) ?? "file",
        url: undefined,
        parseResult: (item.parseResult as ParseResult) ?? {
          animeTitle: "",
          animeYear: null,
          extensionName: { result: "", type: "", raw: "", trueName: "" },
          fileName: "",
          groups: [],
        },
        animeTitle: (item.parseResult as ParseResult)?.animeTitle ?? "",
        animeYear: (item.parseResult as ParseResult)?.animeYear ?? null,
        episode: (item.parseResult as ParseResult)?.episode,
        extensionName: (item.parseResult as ParseResult)?.extensionName ?? { result: "", type: "", raw: "", trueName: "" },
        fileName: (item.parseResult as ParseResult)?.fileName ?? "",
        groups: (item.parseResult as ParseResult)?.groups ?? [],
        noBrowser: (item.parseResult as ParseResult)?.noBrowser,
        videoSource: (item.parseResult as ParseResult)?.videoSource,
        videoQuality: (item.parseResult as ParseResult)?.videoQuality,
        videoSubtitle: (item.parseResult as ParseResult)?.videoSubtitle,
        drives: (item.drives as Array<{ driveId: string; driveName: string; path: string }>) ?? [],
        modified: (item.modified as string | null) ?? null,
      })) as FileData;
      if (fileData.fileList.length) {
        showArtPlayer.value = true;
      }
    } catch (error: any) {
      console.error("获取聚合文件列表时发生", error, "错误");
      state.fileData.errorCode = error?.response?.status ?? error.code;
      state.fileData.errorMessage =
        error?.response?.data?.message ?? error.message;
    } finally {
      state.fileData.isLoading = false;
    }
  }

  const probeMetaState = new WeakMap<
    AnimeFileItem,
    { driveId: string; promise: Promise<FileProbeMeta | null> }
  >();

  interface FileUrlResponse {
    data?: { data?: { url?: string } };
  }

  // 字幕直链解析可能被自动预取和 Player 同时触发，复用同一个请求避免重复。
  const pendingSubtitleUrlRequests = new WeakMap<
    AnimeFileItem,
    Promise<FileUrlResponse>
  >();

  function requestProbeMeta(
    file: AnimeFileItem,
    driveId: string,
    path: string
  ): Promise<FileProbeMeta | null> {
    const state = probeRequests.get(file);
    if (state?.driveId === driveId) {
      const tracked = probeMetaState.get(file);
      if (tracked) return tracked.promise;
    }

    if (file.probeMeta && state && state.driveId !== driveId) {
      file.probeMeta = null;
    }

    const generation = (state?.generation ?? 0) + 1;
    probeRequests.set(file, { driveId, generation, pending: true });
    probeRequestVersion.value += 1;

    const promise = api
      .get("/v2/anime/file/meta", { params: { drive: driveId, path }, timeout: 6000 })
      .then((result) => (result.data?.data ?? null) as FileProbeMeta | null)
      .catch(() => null)
      .then((meta) => {
        const current = probeRequests.get(file);
        if (current?.generation !== generation) return meta;
        if (meta) file.probeMeta = meta;
        probeRequests.set(file, { driveId, generation, pending: false });
        probeRequestVersion.value += 1;
        return meta;
      });

    probeMetaState.set(file, { driveId, promise });
    return promise;
  }

  async function resolveFileUrl(fileIndex: number, force = false): Promise<string> {
    const file = fileData.fileList[fileIndex];
    if (!file) throw new Error("File not found");
    const isSubtitle = file.parseResult?.extensionName?.type === "subtitle";

    const drives = file.drives;
    if (!drives?.length) throw new Error("No drives available for this file");

    const preferredId = preferredDrive.value?.id ?? null;
    let targetDrive = drives.find((d) => d.driveId === preferredId);
    if (!targetDrive) targetDrive = drives[0];

    const driveInfo = driveData.value?.list.find((d) => d.id === targetDrive!.driveId);
    let endpointId: number | undefined;
    if (driveInfo) {
      endpointId =
        preferredEndpointId.value ??
        myDrive.value.selectedEndpoints[targetDrive!.driveId] ??
        driveInfo.endpoints?.[0]?.id;
    }

    // 字幕文件不需要编码探测；视频才需要。
    if (!isSubtitle) {
      void requestProbeMeta(file, targetDrive.driveId, targetDrive.path);
    }

    // 字幕 URL 可能是短时签名链接，不复用缓存；视频继续复用。
    if (file.url && !force && !isSubtitle) {
      return file.url;
    }

    const params: Record<string, string | number> = {
      drive: targetDrive!.driveId,
      path: targetDrive!.path,
    };
    if (endpointId != null) params.endpoint = endpointId;

    let urlPromise: Promise<FileUrlResponse>;
    const pending = isSubtitle && !force
      ? pendingSubtitleUrlRequests.get(file)
      : undefined;
    if (pending) {
      urlPromise = pending;
    } else {
      // AxiosResponse 的 data 结构与这里的局部响应类型一致。
      urlPromise = api.get("/v2/anime/file/url", {
        params,
      }) as unknown as Promise<FileUrlResponse>;
      if (isSubtitle) {
        pendingSubtitleUrlRequests.set(file, urlPromise);
        urlPromise.then(
          () => {
            if (pendingSubtitleUrlRequests.get(file) === urlPromise) {
              pendingSubtitleUrlRequests.delete(file);
            }
          },
          () => {
            if (pendingSubtitleUrlRequests.get(file) === urlPromise) {
              pendingSubtitleUrlRequests.delete(file);
            }
          },
        );
      }
    }

    const result = await urlPromise;
    const resolvedUrl = result.data?.data?.url;
    if (!resolvedUrl) throw new Error("获取文件链接失败");
    file.url = resolvedUrl;

    // 解析字幕 URL 不能覆盖当前视频的实际线路状态。
    if (!isSubtitle) {
      fileData.actualDriveId = targetDrive!.driveId;
      fileData.actualEndpointId = endpointId ?? null;
    }

    return resolvedUrl;
  }

  function setPreferredDrive(driveId: string, endpointId?: number) {
    const oldDriveId = myDrive.value.selectedDrive;
    myDrive.value.selectedDrive = driveId;
    if (endpointId != null) {
      myDrive.value.selectedEndpoints = {
        ...myDrive.value.selectedEndpoints,
        [driveId]: endpointId,
      };
    }
    if (oldDriveId !== driveId) {
      preferredEndpointId.value = null;
    }
    reResolveIfActiveFileOnDrive(driveId);
  }

  function setPreferredEndpoint(endpointId: number) {
    const driveId = preferredDrive.value?.id;
    if (!driveId) return;
    preferredEndpointId.value = endpointId;
    myDrive.value.selectedEndpoints = {
      ...myDrive.value.selectedEndpoints,
      [driveId]: endpointId,
    };
    reResolveIfActiveFileOnDrive(driveId);
  }

  function reResolveIfActiveFileOnDrive(driveId: string) {
    const activeIndex = fileData.activeFileIndex;
    if (activeIndex === null || activeIndex < 0) return;
    const file = fileData.fileList[activeIndex];
    if (!file?.drives?.length) return;
    if (!file.drives.some((d) => d.driveId === driveId)) return;
    const newPreferredEpId = preferredEndpoint.value?.id ?? null;
    if (
      fileData.actualDriveId === driveId &&
      fileData.actualEndpointId === newPreferredEpId
    ) return;
    resolveFileUrl(activeIndex, true);
  }

  function changeEpisode(newEpisode: string): Promise<string | undefined> {
    return new Promise((resolve, reject) => {
      if (!episodeListFind.value(newEpisode)) return reject("episodeNotFound");
      (async () => {
        const oldGroups = activeFile.value?.parseResult?.groups || [];

        const calculateGroupSimilarity = (
          groups: Array<{ result: string }>
        ) => {
          if (!oldGroups.length) return 0;
          const matched = groups.filter((g) =>
            oldGroups.some(
              (og) =>
                og.result.toLowerCase().includes(g.result.toLowerCase()) ||
                g.result.toLowerCase().includes(og.result.toLowerCase())
            )
          );
          return matched.length / oldGroups.length;
        };

        // 本地字幕是针对当前这一集的；切集时清掉，避免下一集继续显示上一集的字幕。
        if (subtitleData.localSubtitle) {
          subtitleData.localSubtitle = null;
          if (subtitleData.activeTrackId === "local") {
            subtitleData.activeTrackId = null;
          }
        }

        fileData.activeEpisode = newEpisode;
        const findResult = (findBetter = true) => {
          let bestMatchIndex = -1;
          let bestSimilarity = 0;

          fileData.fileList.forEach((file, index) => {
            if (
              file?.parseResult?.episode == newEpisode &&
              file?.parseResult?.extensionName?.type == "video" &&
              (findBetter ? file?.parseResult?.noBrowser === false : true)
            ) {
              const similarity = calculateGroupSimilarity(
                file.parseResult.groups || []
              );

              if (similarity > bestSimilarity) {
                bestSimilarity = similarity;
                bestMatchIndex = index;
              }
            }
          });

          if (bestSimilarity === 0) {
            return fileData.fileList.findIndex((file) => {
              return (
                file?.parseResult?.episode == newEpisode &&
                file?.parseResult?.extensionName?.type == "video" &&
                (findBetter ? file?.parseResult?.noBrowser === false : true)
              );
            });
          }

          return bestMatchIndex;
        };
        const bestIndex = findResult() != -1 ? findResult() : findResult(false);

        const previousIndex = fileData.activeFileIndex;
        fileData.activeFileIndex = bestIndex;
        // 先选字幕并预取字幕直链/文本，与视频直链解析并行，避免串行等待。
        autoSubtitle("episode-change");

        try {
          await resolveFileUrl(bestIndex);
        } catch (err) {
          fileData.activeFileIndex = previousIndex;
          autoSubtitle("initial");
          return reject(err);
        }

        if (!artInstance.value)
          return reject(new Error("Artplayer instance not initialized"));
        artInstance.value.once("video:canplaythrough", () => {
          if (fileData.activeEpisode == newEpisode) {
            resolve(undefined);
          } else {
            reject("视频集数切换被其他事件中断");
          }
        });
        artInstance.value.once("error", (error: any) => {
          if (fileData.activeEpisode == newEpisode) {
            reject(error);
          }
        });
      })();
    });
  }

  function changeVideo(newVideoUrl: string, noEp = false) {
    return new Promise((resolve, reject) => {
      const previousEpisode = fileData.activeEpisode;
      fileData.activeFileIndex = fileData.fileList.findIndex(
        (file) => {
          return file?.url == newVideoUrl;
        }
      );

      const nextFile = activeFile.value;
      if (!nextFile || nextFile.parseResult?.extensionName?.type !== "video") {
        clearSubtitleSelection();
      } else {
        const nextEpisode = nextFile.parseResult?.episode ?? null;
        if (!noEp) fileData.activeEpisode = nextEpisode;

        const episodeChanged = previousEpisode !== fileData.activeEpisode;
        if (episodeChanged && subtitleData.localSubtitle) {
          subtitleData.localSubtitle = null;
        }
        autoSubtitle(episodeChanged ? "episode-change" : "file-change");
      }

      if (!artInstance.value)
        throw new Error("Artplayer instance not initialized");
      artInstance.value.once("video:canplaythrough", () => {
        if (activeFile.value?.url == newVideoUrl) {
          resolve(undefined);
        } else {
          reject("视频切换被其他事件中断");
        }
      });
      if (!artInstance.value)
        throw new Error("Artplayer instance not initialized");
      artInstance.value.once("error", (error: any) => {
        if (activeFile.value?.url == newVideoUrl) {
          reject(error);
        }
      });
    });
  }

  async function getAnimeViewHistory() {
    return await api.post("/v2/anime/history/my", {
      animeID: laID.value,
    });
  }

  async function reportView(isWebPlayer: boolean, watchMethod: string) {
    const content = {
      animeID: laID.value,
      fileName: activeFile.value?.name,
      currentTime: isWebPlayer ? artInstance.value?.currentTime : null,
      totalTime: isWebPlayer ? artInstance.value?.duration : null,
      watchMethod,
      useDrive: fileData.actualDriveId ?? preferredDrive.value?.id,
    };
    try {
      await api.post("/v2/anime/history/report", content, {
        timeout: 3000,
      });
    } catch (error) {
      console.error("播放进度上报失败", content, error);
    }
  }

  async function autoPlay() {
    try {
      const viewHistory = await getAnimeViewHistory();
      viewHistory.data.data = viewHistory.data.data?.filter(
        (record: any) => record.watchMethod == "WebPlayer"
      );

      if (viewHistory.data.data?.length == 0) {
        return firstThisAnime();
      }
      const lastRecord = viewHistory.data.data[0];
      if (!fileData.fileList)
        throw new Error("File list not initialized");
      const findThisFile = fileData.fileList.find((file) => {
        return file?.name == lastRecord.fileName;
      });

      if (findThisFile) {
        try {
          const fileIndex = fileData.fileList.findIndex((f) => f.name === findThisFile.name);
          if (fileIndex !== -1) {
            const url = await resolveFileUrl(fileIndex);
            await changeVideo(url);
          }
          seekByHistory(lastRecord);
        } catch (error) {
          console.error("切换视频时失败", error);
        }
      } else {
        try {
          await changeEpisode(lastRecord?.episode);
          seekByHistory(lastRecord);
        } catch (error) {
          console.error("切换集数时失败", error);
          if (error == "episodeNotFound") {
            return firstThisAnime();
          }
        }
      }
    } catch (error) {
      console.error(error);
      firstThisAnime();
    }
  }

  async function firstThisAnime() {
    if (episodeList.value.length) {
      changeEpisode(episodeList.value[0].episode);
    } else if (fileData.fileList.length) {
      const index = fileData.fileList.findIndex((file) => {
        return (
          file?.type == "file" &&
          file?.parseResult?.extensionName?.type == "video"
        );
      });
      if (index !== -1) {
        try {
          const url = await resolveFileUrl(index);
          changeVideo(url);
        } catch (err) {
          console.error("解析首个视频 URL 失败:", err);
        }
      }
    }
  }

  async function seekByHistory(history: {
    currentTime?: number;
    episode?: string;
    totalTime?: number;
  }) {
    if (!history?.currentTime) return;
    if (
      !history.totalTime ||
      history.totalTime <= 0 ||
      history.currentTime / history.totalTime >= WATCH_DONE_RATIO
    ) {
      notifySuccess.value("本话上次已看完");
      return;
    }

    if (!artInstance.value?.video)
      throw new Error("Artplayer video element not initialized");
    artInstance.value.video.currentTime = history.currentTime;
    const ep = history?.episode ? `第 ${history.episode} 话` : "";
    const m = Math.floor(history?.currentTime / 60)
      .toString()
      .padStart(2, "0");
    const s = (history?.currentTime % 60).toString().padStart(2, "0");
    notifyInfo.value(`上次${ep}播放到 ${m}:${s}, 已自动跳转`, {
      duration: 5000,
    });
  }

  async function changeEpisodeAutoHistory(episode: string) {
    if (episode === fileData.activeEpisode) return;
    const result = await Promise.allSettled([
      getAnimeViewHistory(),
      changeEpisode(episode),
    ]);
    if (result[1].status == "rejected") {
      throw result[1].reason;
    }
    if (result[0].status !== "rejected") {
      const viewHistory = (result[0] as PromiseFulfilledResult<any>).value;
      if (viewHistory.data.data.length) {
        const record = viewHistory.data.data.find(
          (record: {
            episode?: string;
            watchMethod?: string;
            currentTime?: number;
            totalTime?: number;
          }) => {
            return episodeNumbersMatch(record.episode, episode, episodeStart.value);
          }
        );
        if (record) await seekByHistory(record);
      }
    }
  }

  type AutoSubtitleReason =
    | "episode-change"
    | "file-change"
    | "enable"
    | "reset"
    | "initial";

  function clearSubtitleSelection() {
    subtitleData.activeTrackId = null;
    subtitleData.manualOverride = false;
    subtitleData.status = "idle";
    subtitleData.error = null;
    subtitleData.autoReason = null;
  }

  function setSubtitleStatus(status: SubtitleStatus, error: string | null = null) {
    subtitleData.status = status;
    subtitleData.error = error;
  }

  function retrySubtitle() {
    if (!subtitleData.activeTrackId) {
      autoSubtitle("initial");
      return;
    }
    subtitleData.status = "loading";
    subtitleData.error = null;
    subtitleData.retryToken += 1;
  }

  function autoSubtitle(reason: AutoSubtitleReason): SubtitleTrack | null {
    const video = activeFile.value;
    if (!video || video.parseResult?.extensionName?.type !== "video") {
      clearSubtitleSelection();
      return null;
    }

    if (reason === "episode-change" && subtitleData.localSubtitle) {
      subtitleData.localSubtitle = null;
      if (subtitleData.activeTrackId === "local") {
        subtitleData.activeTrackId = null;
      }
    }

    if (!subtitleData.enabled) return null;

    if (reason === "episode-change" || reason === "reset") {
      subtitleData.manualOverride = false;
    }

    // 用户手动选择的字幕（含本地上传）在切片源时保留；
    // 但切集时上面的逻辑已经清掉 manualOverride，会重新自动选择。
    if (subtitleData.manualOverride && reason === "file-change") {
      const current = subtitleTracks.value.find(
        (track) => track.id === subtitleData.activeTrackId,
      );
      if (current) return current;
    }

    const result = selectAutoSubtitle({
      video,
      tracks: externalSubtitleTracks.value,
      preference: subtitlePreference.value,
      preferredGroup: getGroupPreference(subtitlePreference.value, laID.value),
      singleEpisode: isSingleEpisode.value,
      episodeStart: episodeStart.value,
    });

    subtitleData.activeTrackId = result.track?.id ?? null;
    subtitleData.manualOverride = false;
    subtitleData.autoReason = result.reason;
    subtitleData.error = null;
    subtitleData.status = result.track ? "loading" : "idle";
    // 选中后立即预取字幕直链，与视频直链/首帧并行，Player 直接复用该请求。
    if (
      result.track?.source === "external" &&
      result.track.fileIndex != null
    ) {
      void resolveFileUrl(result.track.fileIndex).catch(() => undefined);
    }
    return result.track;
  }

  function selectSubtitle(trackId: string) {
    const track = subtitleTracks.value.find((item) => item.id === trackId);
    if (!track) return;

    if (track.source !== "local") {
      subtitleData.localSubtitle = null;
    }

    subtitleData.activeTrackId = track.id;
    subtitleData.enabled = true;
    subtitleData.manualOverride = true;
    subtitleData.offset = 0;
    subtitleData.status = "loading";
    subtitleData.error = null;
    subtitleData.autoReason = null;

    subtitlePreference.value = setLanguagePreference(
      subtitlePreference.value,
      languagePreferenceFromTrack(track.language),
    );
    if (track.groupKey) {
      subtitlePreference.value = setGroupPreference(
        subtitlePreference.value,
        laID.value,
        track.groupKey,
      );
    } else if (track.source === "local") {
      subtitlePreference.value = setGroupPreference(
        subtitlePreference.value,
        laID.value,
        null,
      );
    }
    subtitlePreference.value = setEnabledPreference(
      subtitlePreference.value,
      laID.value,
      true,
    );
  }

  function setSubtitleEnabled(enabled: boolean) {
    subtitleData.enabled = enabled;
    subtitlePreference.value = setEnabledPreference(
      subtitlePreference.value,
      laID.value,
      enabled,
    );

    if (!enabled) {
      subtitleData.status = "idle";
      subtitleData.error = null;
      return;
    }

    const video = activeFile.value;
    const current = subtitleTracks.value.find(
      (track) => track.id === subtitleData.activeTrackId,
    );
    const valid =
      !!video &&
      video.parseResult?.extensionName?.type === "video" &&
      !!current &&
      (current.source === "local" ||
        subtitleData.manualOverride ||
        isTrackForVideo(current, video, {
          singleEpisode: isSingleEpisode.value,
          episodeStart: episodeStart.value,
        }));

    if (valid) {
      subtitleData.status = "loading";
      subtitleData.error = null;
    } else {
      autoSubtitle("enable");
    }
  }

  function setSubtitleOffset(offset: number) {
    subtitleData.offset = Math.max(
      -5,
      Math.min(5, Math.round(offset * 10) / 10),
    );
  }

  function resetSubtitlePreference() {
    subtitlePreference.value = clearAnimePreference(
      subtitlePreference.value,
      laID.value,
    );
    subtitlePreference.value = setLanguagePreference(
      subtitlePreference.value,
      "auto",
    );
    subtitlePreference.value = setEnabledPreference(
      subtitlePreference.value,
      laID.value,
      true,
    );
    subtitleData.enabled = true;
    subtitleData.manualOverride = false;
    autoSubtitle("reset");
  }

  async function uploadLocalSubtitle(file: File) {
    const fileExtension = file.name.split(".").pop()?.toLowerCase();
    if (!["srt", "ass", "ssa", "vtt"].includes(fileExtension || "")) {
      throw new Error("不支持的字幕格式，请上传 .srt、.ass、.ssa 或 .vtt 格式的字幕");
    }

    if (file.size > 10 * 1024 * 1024) {
      throw new Error("字幕文件过大，请上传小于 10MB 的文件");
    }

    const buffer = await file.arrayBuffer();
    const decoded = decodeSubtitleBuffer(buffer);
    if (!decoded.text.trim()) throw new Error("字幕文件为空或无法解码");

    const format = detectSubtitleFormat(decoded.text, file.name);
    if (format === "unknown") {
      throw new Error("无法识别字幕格式，请确认文件内容为 SRT/ASS/SSA/VTT");
    }

    subtitleData.localSubtitle = {
      name: file.name,
      content: decoded.text,
      type: fileExtension || format,
      format,
    };
    subtitleData.enabled = true;
    subtitleData.activeTrackId = "local";
    subtitleData.manualOverride = true;
    subtitleData.offset = 0;
    subtitleData.status = "loading";
    subtitleData.error = null;
    subtitleData.autoReason = null;
    // 同名本地字幕替换时 activeTrackId 仍是 local，需要显式让 Player 重新加载内容。
    subtitleData.retryToken += 1;

    const detected = detectSubtitleLanguage(file.name);
    subtitlePreference.value = setLanguagePreference(
      subtitlePreference.value,
      languagePreferenceFromTrack(detected.language),
    );
    subtitlePreference.value = setGroupPreference(
      subtitlePreference.value,
      laID.value,
      null,
    );
    subtitlePreference.value = setEnabledPreference(
      subtitlePreference.value,
      laID.value,
      true,
    );
  }

  function clearLocalSubtitle() {
    const wasLocal = subtitleData.activeTrackId === "local";
    subtitleData.localSubtitle = null;
    if (wasLocal) {
      subtitleData.activeTrackId = null;
      subtitleData.manualOverride = false;
      autoSubtitle("file-change");
    }
  }

  async function selectAndPlayVideo(fileIndex: number) {
    const file = fileData.fileList[fileIndex];
    if (!file) return;
    if (!file.url) {
      try {
        await resolveFileUrl(fileIndex);
      } catch {
        notifyError.value("获取文件链接失败");
        return;
      }
    }
    if (file.url === activeFile.value?.url) return;
    const result = await Promise.allSettled([
      getAnimeViewHistory(),
      changeVideo(file.url!),
    ]);
    if (result[0].status !== "rejected") {
      const viewHistory = (result[0] as PromiseFulfilledResult<any>).value;
      if (viewHistory?.data?.data?.length) {
        const recentRecord =
          viewHistory.data.data.find(
            (record: any) => record.fileName == file.name
          ) ??
          viewHistory.data.data.find((record: any) =>
            episodeNumbersMatch(
              record.episode,
              file.parseResult?.episode,
              episodeStart.value
            )
          );
        seekByHistory(recentRecord);
      }
    }
  }

  async function selectAndPlayMusic(fileIndex: number) {
    const file = fileData.fileList[fileIndex];
    if (!file) return;
    if (!file.url) {
      try {
        await resolveFileUrl(fileIndex);
      } catch {
        notifyError.value("获取文件链接失败");
        return;
      }
    }
    changeVideo(file.url!, true);
  }

  async function openAttachment(fileIndex: number) {
    const file = fileData.fileList[fileIndex];
    if (!file) return;
    if (!file.url) {
      try {
        await resolveFileUrl(fileIndex);
      } catch {
        notifyError.value("获取文件链接失败");
        return;
      }
    }
    window.open(file.url, "_blank", "noopener,noreferrer");
  }

  function $reset() {
    laID.value = 0;
    state.animeData = { isLoading: true, errorCode: null, errorMessage: null };
    state.driveData = { isLoading: true, errorCode: null, errorMessage: null };
    state.fileData = { isLoading: true, errorCode: null, errorMessage: null };
    animeData.value = null;
    driveData.value = null;
    preferredEndpointId.value = null;
    myDrive.value = { rememberMyChoice: false, selectedDrive: null, selectedEndpoints: {} };
    fileData.activeEpisode = null;
    fileData.activeFileIndex = null;
    fileData.fileList = [];
    fileData.actualDriveId = null;
    fileData.actualEndpointId = null;
    subtitleData.enabled = true;
    subtitleData.activeTrackId = null;
    subtitleData.localSubtitle = null;
    subtitleData.offset = 0;
    subtitleData.retryToken = 0;
    subtitleData.status = "idle";
    subtitleData.error = null;
    subtitleData.manualOverride = false;
    subtitleData.autoReason = null;
    artInstance.value = null;
    showArtPlayer.value = false;
    showAdminTools.value = false;
    isFileBrowserOpen.value = false;
  }

  return reactive({
    // state
    laID,
    state,
    animeData,
    driveData,
    preferredEndpointId,
    myDrive,
    fileData,
    subtitleData,
    artInstance,
    showArtPlayer,
    showAdminTools,
    ascOrder,
    colorEgg,
    isFileBrowserOpen,

    // notify 回调 (页面注入)
    notifyError,
    notifySuccess,
    notifyInfo,

    // getters
    bgmID,
    activeFile,
    activeSubtitle,
    preferredDrive,
    preferredEndpoint,
    actualDrive,
    actualEndpoint,
    actualDriveName,
    actualEndpointName,
    isFallback,
    episodeList,
    noEpisodeList,
    musicList,
    otherList,
    subtitleTracks,
    recommendedSubtitle,
    subtitleController,
    episodeListFind,
    isNoBrowser,
    mediaCapability,
    probeUiState,
    alternativeSource,
    findNextEpisode,
    getColorEgg,

    // actions
    buildPage,
    getAnimeData,
    getDriveData,
    getAggregatedFileData,
    resolveFileUrl,
    setPreferredDrive,
    setPreferredEndpoint,
    reResolveIfActiveFileOnDrive,
    changeEpisode,
    changeVideo,
    getAnimeViewHistory,
    reportView,
    autoPlay,
    firstThisAnime,
    seekByHistory,
    changeEpisodeAutoHistory,
    autoSubtitle,
    selectSubtitle,
    setSubtitleEnabled,
    setSubtitleOffset,
    setSubtitleStatus,
    retrySubtitle,
    resetSubtitlePreference,
    uploadLocalSubtitle,
    clearLocalSubtitle,
    selectAndPlayVideo,
    selectAndPlayMusic,
    openAttachment,
    switchToAlternativeSource,

    // reset
    $reset,
  })
}
