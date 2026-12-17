<template>
  <div
    class="surface-card bg-[#F4F5F7] p-2 text-gray-800 dark:bg-zinc-900 dark:text-zinc-100 rounded-card"
    :class="compact ? 'flex min-h-0 flex-col overflow-hidden text-sm' : ''"
    @click.stop
  >
    <div class="flex shrink-0 items-center gap-2 px-1">
      <div class="min-w-0 flex-1">
        <div class="text-sm font-medium">选择字幕</div>
        <div class="truncate text-xs text-gray-500 dark:text-zinc-400">
          {{ subtitle.episodeLabel }} · {{ externalTracks.length }} 条外挂字幕
        </div>
      </div>
      <NButton
        v-if="showClose"
        quaternary
        circle
        size="tiny"
        aria-label="关闭字幕面板"
        @click="emit('close')"
      >
        <template #icon>
          <span class="text-lg leading-none" aria-hidden="true">×</span>
        </template>
      </NButton>
      <NButton secondary size="tiny" @click="emit('update:enabled', false)">
        关闭字幕
      </NButton>
    </div>

    <div :class="compact ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain' : ''">
      <div
        v-if="subtitle.status === 'error' && subtitle.error"
      class="mt-2 rounded-xs bg-red-50 px-2.5 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200"
    >
      <div class="break-words">{{ subtitle.error }}</div>
      <NButton class="mt-1" size="tiny" secondary @click="emit('retry')">
        重试
      </NButton>
    </div>

    <div
      v-if="subtitle.status === 'loading'"
      class="mt-2 flex items-center gap-2 px-1 text-xs text-gray-500 dark:text-zinc-400"
    >
      <NSpin :size="14" />
      字幕加载中…
    </div>

    <div
      v-if="subtitle.localSubtitle"
      role="button"
      tabindex="0"
      class="mt-2 flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-xs px-2.5 py-2 text-left"
      :class="
        subtitle.activeTrackId === 'local'
          ? 'bg-blue-600 text-white'
          : 'surface-control'
      "
      @click="emit('select-track', 'local')"
      @keydown.enter="emit('select-track', 'local')"
      @keydown.space.prevent="emit('select-track', 'local')"
    >
      <span
        class="inline-flex shrink-0 items-center rounded-xs bg-purple-100 px-1.5 py-0.5 text-[11px] font-medium leading-none text-purple-700 dark:bg-purple-900/50 dark:text-purple-200"
        :class="subtitle.activeTrackId === 'local' ? 'bg-white/20 text-white' : ''"
      >
        本地
      </span>
      <span class="min-w-0 flex-1 truncate text-xs">
        {{ subtitle.localSubtitle.name }}
      </span>
      <span
        class="shrink-0 text-[11px]"
        :class="
          subtitle.activeTrackId === 'local'
            ? 'text-white/70'
            : 'text-gray-500 dark:text-zinc-400'
        "
      >
        {{ subtitle.localSubtitle.format.toUpperCase() }}
      </span>
      <NButton
        text
        size="tiny"
        class="shrink-0"
        :class="
          subtitle.activeTrackId === 'local'
            ? 'text-white/80'
            : 'text-gray-500 dark:text-zinc-400'
        "
        @click.stop="emit('clear-local')"
      >
        清除
      </NButton>
    </div>

    <div
      v-if="visibleTracks.length"
      class="mt-2 grid gap-1"
      role="listbox"
      aria-label="字幕列表"
    >
      <AnimeSubtitleItem
        v-for="track in visibleTracks"
        :key="track.id"
        :track="track"
        :active="track.id === subtitle.activeTrackId"
        :recommended="track.id === subtitle.recommendedTrackId"
        :show-episode="showAll"
        @select="emit('select-track', $event)"
      />
    </div>

    <div
      v-if="!visibleTracks.length && !subtitle.localSubtitle"
      class="mt-2 flex flex-col items-center gap-1 rounded-xs bg-black/5 px-3 py-5 text-center dark:bg-white/5"
    >
      <Icon
        name="material-symbols:subtitles-off"
        class="h-7 w-7 text-gray-400 dark:text-zinc-500"
      />
      <div class="text-sm">本话没有找到外挂字幕</div>
      <div class="text-xs text-gray-500 dark:text-zinc-400">
        可以尝试「查看全部」或上传本地字幕。
      </div>
    </div>

    <div v-if="hiddenCount > 0" class="mt-2 flex justify-center">
      <NButton text size="tiny" @click="showAll = !showAll">
        {{ showAll ? "只看本话" : `查看全部 ${externalTracks.length} 条` }}
      </NButton>
    </div>

    <div
      v-if="activeTrack"
      class="mt-2 flex flex-wrap items-center gap-1.5 rounded-xs px-2.5 py-2 surface-control"
    >
      <span class="text-xs text-gray-500 dark:text-zinc-400">字幕延迟</span>
      <NButton size="tiny" secondary @click="changeOffset(-0.5)">
        −0.5s
      </NButton>
      <span class="min-w-[3.25rem] text-center text-xs tabular-nums">
        {{ offsetLabel }}
      </span>
      <NButton size="tiny" secondary @click="changeOffset(0.5)">
        +0.5s
      </NButton>
      <NButton text size="tiny" @click="emit('update:offset', 0)">
        重置
      </NButton>
    </div>

      <div
        v-if="showHelp"
        class="mt-2 rounded-xs bg-black/5 p-2 text-xs leading-relaxed text-gray-600 dark:bg-white/5 dark:text-zinc-300"
      >
        外挂字幕与视频分离，可以切换不同字幕轨道，或选择设备上的字幕文件。通常中文字幕文件名里会带
        CHS / CHT / 简中 / 繁中 等标记。
      </div>
    </div>

    <div
      class="shrink-0 -mx-2 mt-2 flex flex-wrap items-center gap-1 border-t border-black/5 bg-[#F4F5F7] px-2 pb-1 pt-2 dark:border-white/10 dark:bg-zinc-900"
    >
      <NButton size="small" secondary @click="pickFile">
        <template #icon>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="#6b7280"
            aria-hidden="true"
          >
            <path d="M12 3l5 5h-3v6h-4V8H7l5-5zm-7 16h14v2H5v-2z" />
          </svg>
        </template>
        上传本地字幕
      </NButton>
      <NButton text size="small" @click="emit('reset-preference')">
        恢复自动选择
      </NButton>
      <div class="flex-1"></div>
      <NButton text size="small" @click="showHelp = !showHelp">
        这是什么
      </NButton>
    </div>

    <input
      ref="fileInput"
      type="file"
      accept=".srt,.ass,.ssa,.vtt"
      class="hidden"
      @change="onFileChange"
    />
  </div>
</template>

<script setup lang="ts">
import type {
  SubtitleControllerState,
  SubtitleTrack,
} from "~/composables/subtitle-types";

const props = withDefaults(
  defineProps<{
    subtitle: SubtitleControllerState;
    compact?: boolean;
    showClose?: boolean;
  }>(),
  {
    compact: false,
    showClose: false,
  },
);

const emit = defineEmits<{
  "select-track": [id: string];
  "update:enabled": [value: boolean];
  "upload-local": [file: File];
  "clear-local": [];
  retry: [];
  "update:offset": [value: number];
  "reset-preference": [];
  close: [];
}>();

const showAll = ref(false);
const showHelp = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

const externalTracks = computed(() =>
  props.subtitle.tracks.filter((track) => track.source !== "local"),
);

const episodeTracks = computed(() =>
  externalTracks.value.filter((track) => track.matchesCurrentEpisode),
);

const visibleTracks = computed<SubtitleTrack[]>(() =>
  showAll.value ? externalTracks.value : episodeTracks.value,
);

const hiddenCount = computed(
  () => externalTracks.value.length - episodeTracks.value.length,
);

const activeTrack = computed(
  () =>
    props.subtitle.tracks.find(
      (track) => track.id === props.subtitle.activeTrackId,
    ) ?? null,
);

const offsetLabel = computed(() => {
  const value = props.subtitle.offset;
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}s`;
});

watch(
  () => props.subtitle.episodeLabel,
  () => {
    showAll.value = false;
  },
);

function changeOffset(delta: number) {
  emit(
    "update:offset",
    Math.round((props.subtitle.offset + delta) * 10) / 10,
  );
}

function pickFile() {
  fileInput.value?.click();
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit("upload-local", file);
  input.value = "";
}
</script>
