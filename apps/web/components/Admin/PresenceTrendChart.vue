<template>
  <div>
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
        <span class="inline-flex items-center gap-1.5">
          <i class="h-2 w-2 rounded-pill bg-[#2080F0]" />
          总在线
        </span>
        <span class="inline-flex items-center gap-1.5">
          <i class="h-2 w-2 rounded-pill bg-[#18A058]" />
          正在播放
        </span>
      </div>
      <div class="text-xs text-gray-400">每 5 分钟采样 · 最近 24 小时</div>
    </div>

    <div v-if="!hasPoints" class="grid h-[200px] place-items-center rounded-control bg-white/60 px-4 text-center text-xs text-gray-400 dark:bg-zinc-800/40">
      暂无采样数据，服务运行后每 5 分钟记录一次
    </div>

    <div v-else class="relative">
      <svg
        data-testid="presence-chart"
        :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
        preserveAspectRatio="none"
        class="block h-[200px] w-full"
        @mouseleave="hoverIndex = null"
      >
        <defs>
          <linearGradient id="presence-total-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2080F0" stop-opacity="0.18" />
            <stop offset="100%" stop-color="#2080F0" stop-opacity="0" />
          </linearGradient>
        </defs>

        <line
          v-for="line in gridLines"
          :key="line"
          :x1="0"
          :x2="WIDTH"
          :y1="line"
          :y2="line"
          stroke="currentColor"
          class="text-gray-200 dark:text-zinc-700"
          stroke-width="1"
          stroke-dasharray="4 4"
          vector-effect="non-scaling-stroke"
        />

        <path :d="totalArea" fill="url(#presence-total-fill)" />
        <polyline
          :points="totalLine"
          fill="none"
          stroke="#2080F0"
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        />
        <polyline
          :points="playingLine"
          fill="none"
          stroke="#18A058"
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        />

        <line
          v-if="hoverMarks"
          :x1="hoverMarks.total.x"
          :x2="hoverMarks.total.x"
          :y1="0"
          :y2="HEIGHT"
          stroke="currentColor"
          class="text-gray-300 dark:text-zinc-600"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />

        <rect
          :width="WIDTH"
          :height="HEIGHT"
          fill="transparent"
          @mousemove="handleMove"
          @click="handleMove"
        />
      </svg>

      <span class="pointer-events-none absolute left-1 top-0 rounded-xs bg-white/70 px-1 text-[10px] leading-4 text-gray-400 dark:bg-zinc-900/50">
        {{ maxValue }}
      </span>
      <span class="pointer-events-none absolute bottom-0 left-1 rounded-xs bg-white/70 px-1 text-[10px] leading-4 text-gray-400 dark:bg-zinc-900/50">
        0
      </span>

      <template v-if="hoverMarks">
        <span
          class="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-[#2080F0] ring-2 ring-white dark:ring-zinc-900"
          :style="{ left: percentX(hoverMarks.total.x), top: percentY(hoverMarks.total.y) }"
        />
        <span
          class="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-[#18A058] ring-2 ring-white dark:ring-zinc-900"
          :style="{ left: percentX(hoverMarks.playing.x), top: percentY(hoverMarks.playing.y) }"
        />

        <div
          class="pointer-events-none absolute top-1 z-10 min-w-[132px] -translate-x-1/2 rounded-xs bg-white px-2.5 py-2 text-xs shadow-md ring-1 ring-black/5 dark:bg-zinc-800 dark:ring-white/10"
          :style="{ left: tooltipLeft }"
        >
          <div class="mb-1 text-[11px] text-gray-400">
            {{ dayjs(hoverMarks.point.recordedAt).format("MM-DD HH:mm") }}
          </div>
          <div class="flex items-center justify-between gap-4">
            <span class="text-gray-500 dark:text-gray-400">总在线</span>
            <span class="font-semibold text-gray-800 dark:text-gray-200">{{ hoverMarks.point.total }}</span>
          </div>
          <div class="flex items-center justify-between gap-4">
            <span class="text-gray-500 dark:text-gray-400">正在播放</span>
            <span class="font-semibold text-gray-800 dark:text-gray-200">{{ hoverMarks.point.playing }}</span>
          </div>
          <div class="flex items-center justify-between gap-4 text-[11px] text-gray-400">
            <span>登录 {{ hoverMarks.point.users }} · 游客 {{ hoverMarks.point.guests }}</span>
          </div>
        </div>
      </template>
    </div>

    <div v-if="hasPoints" class="mt-1 flex justify-between text-[10px] text-gray-400">
      <span v-for="(label, index) in xLabels" :key="`${label}-${index}`">{{ label }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import dayjs from "dayjs";
import type { PresencePoint } from "@lavaanime/shared";
import {
  buildChartGeometry,
  indexFromRatio,
  niceMaxValue,
  pickLabelIndices,
  toAreaPath,
  toPolylinePoints,
} from "~/utils/presence";

const props = defineProps<{
  points: PresencePoint[];
}>();

const WIDTH = 720;
const HEIGHT = 220;
const PAD_Y = 14;

const hoverIndex = ref<number | null>(null);

const hasPoints = computed(() => props.points.length > 0);

const maxValue = computed(() => {
  let peak = 0;
  for (const point of props.points) {
    if (point.total > peak) peak = point.total;
    if (point.playing > peak) peak = point.playing;
  }
  return niceMaxValue(peak);
});

const totalGeometry = computed(() =>
  buildChartGeometry(
    props.points.map((point) => point.total),
    WIDTH,
    HEIGHT,
    maxValue.value,
    PAD_Y
  )
);

const playingGeometry = computed(() =>
  buildChartGeometry(
    props.points.map((point) => point.playing),
    WIDTH,
    HEIGHT,
    maxValue.value,
    PAD_Y
  )
);

const totalLine = computed(() => toPolylinePoints(totalGeometry.value));
const playingLine = computed(() => toPolylinePoints(playingGeometry.value));
const totalArea = computed(() => toAreaPath(totalGeometry.value, WIDTH, HEIGHT));

const gridLines = computed(() => {
  const plotHeight = HEIGHT - PAD_Y * 2;
  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => PAD_Y + plotHeight * ratio);
});

const xLabels = computed(() =>
  pickLabelIndices(props.points.length, 5).map((index) =>
    dayjs(props.points[index].recordedAt).format("HH:mm")
  )
);

const hoverMarks = computed(() => {
  if (hoverIndex.value == null) return null;
  const point = props.points[hoverIndex.value];
  const total = totalGeometry.value[hoverIndex.value];
  const playing = playingGeometry.value[hoverIndex.value];
  if (!point || !total || !playing) return null;
  return { point, total, playing };
});

const percentX = (x: number) => `${(x / WIDTH) * 100}%`;
const percentY = (y: number) => `${(y / HEIGHT) * 100}%`;

const tooltipLeft = computed(() => {
  if (!hoverMarks.value) return "50%";
  const percent = (hoverMarks.value.total.x / WIDTH) * 100;
  return `${Math.min(86, Math.max(14, percent))}%`;
});

function handleMove(event: MouseEvent): void {
  const target = event.currentTarget as SVGRectElement | null;
  if (!target) return;
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0) return;
  hoverIndex.value = indexFromRatio(
    (event.clientX - rect.left) / rect.width,
    props.points.length
  );
}
</script>
