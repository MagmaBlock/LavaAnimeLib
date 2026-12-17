<template>
  <article class="surface-card bg-[#F4F5F7] p-4 dark:bg-zinc-800/70 rounded-card">
    <!-- 类型 / 模块 / PR -->
    <div class="mb-2 flex flex-wrap items-center gap-1.5">
      <span
        class="inline-flex items-center rounded-xs px-2 py-0.5 text-xs font-medium"
        :class="categoryClass"
      >
        {{ entry.categoryLabel }}
      </span>
      <span
        v-if="entry.scopeLabel"
        class="inline-flex items-center rounded-xs bg-white px-2 py-0.5 text-xs text-zinc-500 dark:bg-zinc-700/60 dark:text-zinc-300"
      >
        {{ entry.scopeLabel }}
      </span>
      <span
        v-if="entry.breaking"
        class="inline-flex items-center rounded-xs bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
      >
        破坏性变更
      </span>
      <a
        v-if="entry.prNumber"
        :href="entry.prUrl ?? undefined"
        target="_blank"
        rel="noopener noreferrer"
        class="ml-auto inline-flex shrink-0 items-center rounded-xs bg-white px-2 py-0.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50 dark:bg-zinc-700/60 dark:text-blue-300 dark:hover:bg-zinc-700"
      >
        #{{ entry.prNumber }}
      </a>
    </div>

    <!-- 主标题 -->
    <h3
      class="break-words text-[15px] font-medium leading-6 text-zinc-900 dark:text-zinc-100"
    >
      {{ entry.title }}
    </h3>

    <!-- 结构化正文 -->
    <div
      v-if="blocks.length"
      class="mt-2.5 space-y-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300"
    >
      <template v-for="(block, index) in blocks" :key="index">
        <p v-if="block.type === 'paragraph'" class="break-words">
          {{ block.text }}
        </p>
        <p
          v-else-if="block.type === 'heading'"
          class="break-words text-[13px] font-medium text-zinc-500 dark:text-zinc-400"
        >
          {{ block.text }}
        </p>
        <ul v-else class="space-y-1.5">
          <li
            v-for="(item, itemIndex) in block.items"
            :key="itemIndex"
            class="flex gap-2 break-words"
            :style="{ paddingLeft: `${item.depth * 12}px` }"
          >
            <span
              v-if="!block.ordered"
              class="mt-[9px] h-1 w-1 shrink-0 rounded-pill bg-zinc-400 dark:bg-zinc-500"
            ></span>
            <span v-else class="shrink-0 text-xs leading-6 text-zinc-400">
              {{ itemIndex + 1 }}.
            </span>
            <span class="min-w-0 flex-1">{{ item.text }}</span>
          </li>
        </ul>
      </template>

      <button
        v-if="foldable"
        type="button"
        class="inline-flex items-center gap-1 rounded-pill bg-white px-3 py-1 text-xs font-medium text-blue-600 transition hover:bg-[#ECEEF1] active:bg-[#E5E7EB] dark:bg-zinc-700/60 dark:text-blue-300 dark:hover:bg-zinc-700"
        @click="expanded = !expanded"
      >
        <Icon
          :name="
            expanded
              ? 'material-symbols:keyboard-arrow-up'
              : 'material-symbols:keyboard-arrow-down'
          "
          size="14"
        />
        {{ expanded ? "收起" : `展开全部（共 ${preview.totalUnits} 条）` }}
      </button>
    </div>

    <!-- 元信息 -->
    <div
      class="mt-3 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400"
    >
      <img
        v-if="entry.authorAvatarUrl"
        :src="entry.authorAvatarUrl"
        :alt="entry.authorName"
        class="h-5 w-5 shrink-0 rounded-pill object-cover"
        loading="lazy"
        decoding="async"
      />
      <span
        v-else
        class="grid h-5 w-5 shrink-0 place-items-center rounded-pill bg-[#E6E8EC] text-zinc-400 dark:bg-zinc-700"
      >
        <Icon name="material-symbols:person" size="14" />
      </span>
      <span class="min-w-0 truncate">{{ entry.authorName }}</span>
      <span class="shrink-0 opacity-50">·</span>
      <span
        class="shrink-0"
        :title="absoluteDate || undefined"
      >
        {{ relativeDate || absoluteDate }}
      </span>
      <a
        :href="entry.prUrl || entry.commitUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="ml-auto shrink-0 font-medium text-blue-600 hover:underline dark:text-blue-400"
      >
        {{ detailLabel }}
        <span aria-hidden="true">↗</span>
      </a>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { limitChangelogBody, type ChangelogEntry } from "~/utils/changelog";

const props = defineProps<{ entry: ChangelogEntry }>();

const expanded = ref(false);

const preview = computed(() => limitChangelogBody(props.entry.body, 3));
const foldable = computed(() => preview.value.hiddenUnits > 0);
const blocks = computed(() =>
  expanded.value ? props.entry.body : preview.value.blocks,
);

const detailLabel = computed(() =>
  props.entry.prNumber
    ? `查看 PR #${props.entry.prNumber}`
    : `提交 ${props.entry.shortSha}`,
);

const categoryClass = computed(() => {
  switch (props.entry.category) {
    case "feature":
      return "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300";
    case "fix":
      return "bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300";
    default:
      return "bg-zinc-200/80 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300";
  }
});

const absoluteDate = computed(() => {
  const date = new Date(props.entry.date);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => value.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
});

const relativeDate = computed(() => {
  const time = new Date(props.entry.date).getTime();
  if (Number.isNaN(time)) return "";
  const diffSeconds = Math.round((time - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
  ];
  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds) {
      return formatter.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return formatter.format(diffSeconds, "second");
});
</script>
