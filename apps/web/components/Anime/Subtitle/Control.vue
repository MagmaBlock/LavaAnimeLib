<template>
  <div class="flex min-w-0 items-center gap-2">
    <div class="flex shrink-0 items-center gap-1.5">
      <NSwitch
        :value="subtitle.enabled"
        size="small"
        aria-label="字幕开关"
        @update:value="emit('update:enabled', $event)"
      />
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="currentColor"
        class="text-gray-500 dark:text-zinc-400"
        aria-hidden="true"
      >
        <path
          d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 14H4V6h16v12zM6 10h2v2H6v-2zm0 4h8v2H6v-2zm10-4h2v2h-2v-2z"
        />
      </svg>
      <span class="hidden text-sm text-gray-600 sm:inline dark:text-zinc-300">
        字幕
      </span>
    </div>

    <NPopover
      v-if="!isMobile"
      v-model:show="open"
      trigger="click"
      placement="bottom-start"
      :show-arrow="false"
      :style="{ padding: 0 }"
    >
      <template #trigger>
        <button
          type="button"
          class="surface-control flex min-w-0 flex-1 items-center gap-2 rounded-xs px-2.5 py-1.5 text-left"
          aria-haspopup="listbox"
          :aria-expanded="open"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-pill"
            :class="statusDotClass"
          ></span>
          <span class="min-w-0 flex-1 truncate text-sm">{{ summary }}</span>
          <Icon
            name="material-symbols:expand-more"
            class="h-4 w-4 shrink-0 text-gray-400"
          />
        </button>
      </template>
      <div class="w-[380px] max-w-[calc(100vw-24px)]">
        <AnimeSubtitlePanel
          :subtitle="subtitle"
          @select-track="onSelectTrack"
          @update:enabled="(value: boolean) => emit('update:enabled', value)"
          @upload-local="onUploadLocal"
          @clear-local="emit('clear-local')"
          @retry="emit('retry')"
          @update:offset="(value: number) => emit('update:offset', value)"
          @reset-preference="emit('reset-preference')"
        />
      </div>
    </NPopover>

    <button
      v-else
      type="button"
      class="surface-control flex min-w-0 flex-1 items-center gap-2 rounded-xs px-2.5 py-1.5 text-left"
      aria-haspopup="dialog"
      @click="open = true"
    >
      <span
        class="h-2 w-2 shrink-0 rounded-pill"
        :class="statusDotClass"
      ></span>
      <span class="min-w-0 flex-1 truncate text-sm">{{ summary }}</span>
      <Icon
        name="material-symbols:expand-more"
        class="h-4 w-4 shrink-0 text-gray-400"
      />
    </button>

    <NButton
      secondary
      circle
      size="small"
      aria-label="上传本地字幕"
      @click="pickFile"
    >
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
    </NButton>

    <input
      ref="fileInput"
      type="file"
      accept=".srt,.ass,.ssa,.vtt"
      class="hidden"
      @change="onFileChange"
    />

    <NDrawer
      v-if="isMobile"
      v-model:show="open"
      placement="bottom"
      :default-height="600"
      resizable
    >
      <NDrawerContent
        title="字幕"
        closable
        body-content-style="padding: 0"
      >
        <div class="max-h-[70vh] overflow-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <AnimeSubtitlePanel
            :subtitle="subtitle"
            @select-track="onSelectTrack"
            @update:enabled="(value: boolean) => emit('update:enabled', value)"
            @upload-local="onUploadLocal"
            @clear-local="emit('clear-local')"
            @retry="emit('retry')"
            @update:offset="(value: number) => emit('update:offset', value)"
            @reset-preference="emit('reset-preference')"
          />
        </div>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<script setup lang="ts">
import { breakpointsTailwind, useBreakpoints } from "@vueuse/core";
import { useCloseWatcher } from "~/composables/useCloseWatcher";
import type { SubtitleControllerState } from "~/composables/subtitle-types";

const props = defineProps<{
  subtitle: SubtitleControllerState;
}>();

const emit = defineEmits<{
  "select-track": [id: string];
  "update:enabled": [value: boolean];
  "upload-local": [file: File];
  "clear-local": [];
  retry: [];
  "update:offset": [value: number];
  "reset-preference": [];
}>();

const breakpoints = useBreakpoints(breakpointsTailwind);
const isMobile = breakpoints.smaller("sm");
const open = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

useCloseWatcher(
  () => open.value,
  () => {
    open.value = false;
  },
  () => isMobile.value,
);

const activeTrack = computed(
  () =>
    props.subtitle.tracks.find(
      (track) => track.id === props.subtitle.activeTrackId,
    ) ?? null,
);

const summary = computed(() => {
  const subtitle = props.subtitle;
  if (!subtitle.enabled) return "字幕已关闭";
  if (subtitle.status === "error") return "字幕加载失败";
  if (subtitle.status === "loading") return "字幕加载中…";
  if (activeTrack.value?.source === "local") {
    return `本地 · ${shortName(activeTrack.value.name)}`;
  }
  if (activeTrack.value) {
    const group = activeTrack.value.group ?? "未知组";
    const format =
      activeTrack.value.format === "unknown"
        ? "字幕"
        : activeTrack.value.format.toUpperCase();
    return `${activeTrack.value.languageLabel} · ${group} · ${format}`;
  }
  const externalTracks = subtitle.tracks.filter(
    (track) => track.source === "external",
  );
  if (!externalTracks.length) return "本话无外挂字幕";
  if (!externalTracks.some((track) => track.matchesCurrentEpisode)) {
    return "本话未匹配到字幕";
  }
  return "选择字幕";
});

const statusDotClass = computed(() => {
  if (!props.subtitle.enabled) return "bg-gray-300 dark:bg-zinc-600";
  if (props.subtitle.status === "error") return "bg-red-500";
  if (props.subtitle.status === "loading") {
    return "bg-blue-500 animate-pulse";
  }
  if (props.subtitle.status === "ready") return "bg-emerald-500";
  return "bg-gray-300 dark:bg-zinc-600";
});

watch(isMobile, () => {
  open.value = false;
});

function shortName(name: string) {
  return name.length > 22 ? `...${name.slice(-20)}` : name;
}

function onSelectTrack(id: string) {
  emit("select-track", id);
  open.value = false;
}

function onUploadLocal(file: File) {
  emit("upload-local", file);
  open.value = false;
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
