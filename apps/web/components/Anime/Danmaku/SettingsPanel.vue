<template>
  <div class="lava-danmaku-settings-panel flex flex-col gap-3 text-sm text-gray-700 dark:text-gray-200">
    <!-- 密度 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium text-gray-800 dark:text-zinc-100">弹幕密度</span>
        <span class="text-xs text-gray-500 dark:text-zinc-400">
          当前显示 {{ displayedCountText }} / {{ totalCountText }} 条
        </span>
      </div>
      <div
        class="mt-2.5 grid grid-cols-3 gap-1 rounded-control bg-white/70 p-1 dark:bg-zinc-900/50"
        role="group"
        aria-label="弹幕密度"
      >
        <button
          v-for="option in densityOptions"
          :key="option"
          type="button"
          class="flex h-9 min-w-0 items-center justify-center gap-1 rounded-xs px-1 text-xs font-medium transition-colors"
          :class="
            danmaku.settings.density === option
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-black/5 active:bg-black/10 dark:text-zinc-300 dark:hover:bg-white/10'
          "
          :aria-pressed="danmaku.settings.density === option"
          @click="danmaku.settings.density = option"
        >
          <span class="truncate">{{ densityMeta[option].label }}</span>
          <span
            v-if="densityMeta[option].recommended"
            class="hidden text-[10px] opacity-80 sm:inline"
          >
            推荐
          </span>
        </button>
      </div>
      <p class="mt-2 text-xs leading-relaxed text-gray-500 dark:text-zinc-400">
        {{ densityMeta[danmaku.settings.density].description }}
        <span v-if="danmaku.settings.density !== 'all' && totalCount > 0">
          ，已从全量中按时间窗均匀保留更有内容的弹幕。
        </span>
      </p>
    </section>

    <!-- 不透明度 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium text-gray-800 dark:text-zinc-100">不透明度</span>
        <span class="text-xs tabular-nums text-gray-500 dark:text-zinc-400">
          {{ opacityPercent }}%
        </span>
      </div>
      <div class="mt-2">
        <NSlider
          :value="opacityPercent"
          :min="20"
          :max="100"
          :step="5"
          :tooltip="false"
          aria-label="弹幕不透明度"
          @update:value="onOpacityChange"
        />
      </div>
    </section>

    <!-- 显示区域 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium text-gray-800 dark:text-zinc-100">显示区域</span>
        <span class="text-xs text-gray-500 dark:text-zinc-400">只占上半屏，不遮人脸与字幕</span>
      </div>
      <div
        class="mt-2.5 grid grid-cols-4 gap-1 rounded-control bg-white/70 p-1 dark:bg-zinc-900/50"
        role="group"
        aria-label="弹幕显示区域"
      >
        <button
          v-for="item in areaOptions"
          :key="item.value"
          type="button"
          class="h-9 min-w-0 rounded-xs px-1 text-xs font-medium transition-colors"
          :class="
            danmaku.settings.area === item.value
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-black/5 active:bg-black/10 dark:text-zinc-300 dark:hover:bg-white/10'
          "
          :aria-pressed="danmaku.settings.area === item.value"
          @click="danmaku.settings.area = item.value"
        >
          {{ item.label }}
        </button>
      </div>
    </section>

    <!-- 字号 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2">
          <span class="font-medium text-gray-800 dark:text-zinc-100">弹幕字号</span>
          <span class="text-xs text-gray-500 dark:text-zinc-400">
            {{ danmaku.settings.fontSize == null ? "自动自适应" : "手动" }}
            · {{ effectiveFontSize }}px
          </span>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <span class="text-xs text-gray-500 dark:text-zinc-400">自动</span>
          <NSwitch
            :value="danmaku.settings.fontSize == null"
            size="small"
            aria-label="弹幕字号自动自适应"
            @update:value="onAutoFontChange"
          />
        </div>
      </div>
      <div class="mt-2">
        <NSlider
          :value="effectiveFontSize"
          :min="DANMAKU_FONT_SIZE_MIN"
          :max="DANMAKU_FONT_SIZE_MAX"
          :step="1"
          :tooltip="false"
          aria-label="弹幕字号"
          @update:value="onFontSizeChange"
        />
      </div>
      <div class="mt-1.5 flex items-center justify-between gap-2">
        <span class="text-xs text-gray-400 dark:text-zinc-500">
          范围 {{ DANMAKU_FONT_SIZE_MIN }}–{{ DANMAKU_FONT_SIZE_MAX }}px，手动调整后保持你的选择
        </span>
        <button
          type="button"
          class="shrink-0 rounded-xs px-1.5 py-0.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-blue-400 dark:hover:bg-blue-950/40"
          :disabled="danmaku.settings.fontSize == null"
          @click="onResetFont"
        >
          恢复自适应
        </button>
      </div>
    </section>

    <!-- 行间距 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium text-gray-800 dark:text-zinc-100">行间距</span>
        <span class="text-xs text-gray-500 dark:text-zinc-400">
          {{ lineSpacingMeta.ratio }}× 行高
        </span>
      </div>
      <div
        class="mt-2.5 grid grid-cols-3 gap-1 rounded-control bg-white/70 p-1 dark:bg-zinc-900/50"
        role="group"
        aria-label="弹幕行间距"
      >
        <button
          v-for="item in lineSpacingOptions"
          :key="item.value"
          type="button"
          class="h-9 min-w-0 rounded-xs px-1 text-xs font-medium transition-colors"
          :class="
            danmaku.settings.lineSpacing === item.value
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-black/5 active:bg-black/10 dark:text-zinc-300 dark:hover:bg-white/10'
          "
          :aria-pressed="danmaku.settings.lineSpacing === item.value"
          @click="danmaku.settings.lineSpacing = item.value"
        >
          {{ item.label }}
        </button>
      </div>
      <p class="mt-2 text-xs leading-relaxed text-gray-500 dark:text-zinc-400">
        {{ lineSpacingMeta.description }}，防重叠轨道按行高自动拉开上下间距。
      </p>
    </section>

    <!-- 速度 + 显示类型 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium text-gray-800 dark:text-zinc-100">滚动速度</span>
        <span class="text-xs text-gray-500 dark:text-zinc-400">
          {{ speedDescription }}
        </span>
      </div>
      <div
        class="mt-2.5 grid grid-cols-3 gap-1 rounded-control bg-white/70 p-1 dark:bg-zinc-900/50"
        role="group"
        aria-label="弹幕滚动速度"
      >
        <button
          v-for="item in speedOptions"
          :key="item.value"
          type="button"
          class="h-9 min-w-0 rounded-xs px-1 text-xs font-medium transition-colors"
          :class="
            danmaku.settings.speed === item.value
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-black/5 active:bg-black/10 dark:text-zinc-300 dark:hover:bg-white/10'
          "
          :aria-pressed="danmaku.settings.speed === item.value"
          @click="danmaku.settings.speed = item.value"
        >
          {{ item.label }}
        </button>
      </div>

      <div class="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-medium text-gray-600 dark:text-zinc-300">显示类型</span>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label class="flex items-center gap-1.5 text-xs">
            <NSwitch
              :value="danmaku.settings.showScroll"
              size="small"
              aria-label="滚动弹幕"
              @update:value="danmaku.settings.showScroll = $event"
            />
            滚动
          </label>
          <label class="flex items-center gap-1.5 text-xs">
            <NSwitch
              :value="danmaku.settings.showTop"
              size="small"
              aria-label="顶部弹幕"
              @update:value="danmaku.settings.showTop = $event"
            />
            顶部
          </label>
          <label class="flex items-center gap-1.5 text-xs">
            <NSwitch
              :value="danmaku.settings.showBottom"
              size="small"
              aria-label="底部弹幕"
              @update:value="danmaku.settings.showBottom = $event"
            />
            底部
          </label>
        </div>
      </div>
    </section>

    <!-- 行为开关 -->
    <section class="rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="font-medium text-gray-800 dark:text-zinc-100">防重叠</div>
          <div class="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
            自动为滚动弹幕错开轨道，减少互相遮挡
          </div>
        </div>
        <NSwitch
          :value="danmaku.settings.antiOverlap"
          size="small"
          aria-label="弹幕防重叠"
          @update:value="danmaku.settings.antiOverlap = $event"
        />
      </div>
      <div class="mt-3.5 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="font-medium text-gray-800 dark:text-zinc-100">同步倍速</div>
          <div class="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
            调整播放倍速时，弹幕滚动速度同步变化
          </div>
        </div>
        <NSwitch
          :value="danmaku.settings.synchronousPlayback"
          size="small"
          aria-label="弹幕同步倍速"
          @update:value="danmaku.settings.synchronousPlayback = $event"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import type { DanmakuStore } from "~/composables/danmaku";
import type { DanmakuArea } from "~/utils/danmaku-preferences";
import {
  DANMAKU_DENSITY_META,
  DANMAKU_DENSITY_OPTIONS,
  type DanmakuDensity,
} from "~/utils/danmaku-density";
import {
  DANMAKU_AUTO_FONT_SIZE_FALLBACK,
  DANMAKU_FONT_SIZE_MAX,
  DANMAKU_FONT_SIZE_MIN,
  DANMAKU_LINE_SPACING_META,
  DANMAKU_LINE_SPACING_VALUES,
  type DanmakuLineSpacing,
} from "~/utils/danmaku-typography";

const props = defineProps<{
  danmaku: DanmakuStore;
}>();

const densityMeta = DANMAKU_DENSITY_META;
const densityOptions: readonly DanmakuDensity[] = DANMAKU_DENSITY_OPTIONS;

const areaOptions: ReadonlyArray<{ value: DanmakuArea; label: string }> =
  Object.freeze([
    { value: "quarter", label: "1/4" },
    { value: "half", label: "半屏" },
    { value: "threeQuarter", label: "3/4" },
    { value: "full", label: "满屏" },
  ]);

const speedOptions: ReadonlyArray<{ value: number; label: string }> =
  Object.freeze([
    { value: 6, label: "快" },
    { value: 8, label: "适中（8s）" },
    { value: 10, label: "慢" },
  ]);

const lineSpacingOptions: ReadonlyArray<{
  value: DanmakuLineSpacing;
  label: string;
}> = Object.freeze(
  DANMAKU_LINE_SPACING_VALUES.map((value) => ({
    value,
    label: DANMAKU_LINE_SPACING_META[value].label,
  })),
);

const numberFormatter = new Intl.NumberFormat("zh-CN");

const displayedCountText = computed(() =>
  numberFormatter.format(Math.max(0, props.danmaku.displayedCount || 0)),
);
const totalCount = computed(() =>
  Math.max(
    0,
    props.danmaku.allCommentCount || props.danmaku.state.commentCount || 0,
  ),
);
const totalCountText = computed(() => numberFormatter.format(totalCount.value));
const opacityPercent = computed(() =>
  Math.round(props.danmaku.settings.opacity * 100),
);
const effectiveFontSize = computed(() =>
  Math.round(
    props.danmaku.settings.fontSize ??
      props.danmaku.effectiveFontSize ??
      DANMAKU_AUTO_FONT_SIZE_FALLBACK,
  ),
);
const lineSpacingMeta = computed(
  () =>
    DANMAKU_LINE_SPACING_META[props.danmaku.settings.lineSpacing] ??
    DANMAKU_LINE_SPACING_META.standard,
);
const speedDescription = computed(() => {
  switch (props.danmaku.settings.speed) {
    case 6:
      return "较快，约 6 秒划过";
    case 10:
      return "较慢，约 10 秒划过";
    default:
      return "舒缓，约 8 秒划过";
  }
});

function onOpacityChange(value: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return;
  props.danmaku.settings.opacity = Math.min(
    1,
    Math.max(0.2, Math.round(numeric) / 100),
  );
}

function onAutoFontChange(auto: boolean) {
  if (auto) {
    props.danmaku.settings.fontSize = null;
  } else {
    props.danmaku.settings.fontSize = effectiveFontSize.value;
  }
}

function onFontSizeChange(value: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return;
  props.danmaku.settings.fontSize = Math.min(
    DANMAKU_FONT_SIZE_MAX,
    Math.max(DANMAKU_FONT_SIZE_MIN, Math.round(numeric)),
  );
}

function onResetFont() {
  props.danmaku.resetFontSize();
}
</script>
