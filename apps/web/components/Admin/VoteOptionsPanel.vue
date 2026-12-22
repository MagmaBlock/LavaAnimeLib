<template>
  <div class="space-y-4">
    <!-- 导入与添加 -->
    <div class="grid gap-4 lg:grid-cols-2">
      <NCard :bordered="false">
        <template #header>
          <span class="text-base font-semibold">从 Bangumi 批量导入</span>
        </template>
        <div class="flex flex-wrap items-end gap-3">
          <div class="w-[110px]">
            <div class="mb-1.5 text-xs text-gray-500 dark:text-gray-400">年份</div>
            <NInputNumber
              v-model:value="importYear"
              :min="2000"
              :max="2100"
              :precision="0"
              :show-button="false"
              class="w-full"
            />
          </div>
          <div class="w-[140px]">
            <div class="mb-1.5 text-xs text-gray-500 dark:text-gray-400">季度</div>
            <NSelect v-model:value="importMonth" :options="monthOptions" />
          </div>
          <NButton type="primary" :loading="importing" @click="handleImport">
            <template #icon>
              <svg viewBox="0 0 20 20" fill="currentColor" class="h-4 w-4">
                <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.614L6.295 8.235a.75.75 0 1 0-1.09 1.03l4.25 4.5a.75.75 0 0 0 1.09 0l4.25-4.5a.75.75 0 0 0-1.09-1.03l-2.955 3.129V2.75Z" />
                <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
              </svg>
            </template>
            导入本季新番
          </NButton>
        </div>
        <label class="mt-3 flex cursor-pointer items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
          <input
            v-model="autoHideNonJapanTvWeb"
            type="checkbox"
            class="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
          />
          <span class="leading-relaxed">
            导入后自动预隐藏非日本或非 TV/WEB 条目
            <span class="text-gray-400 dark:text-gray-500">
              （全量入库，仅对本次新建条目生效；重复导入不会覆盖你手动设置过的隐藏状态，自动预隐藏的条目可在「仅隐藏」中随时恢复）
            </span>
          </span>
        </label>
        <NAlert
          v-if="lastImportResult"
          class="mt-3"
          type="success"
          :bordered="false"
        >
          <div class="text-xs leading-relaxed">
            最近一次导入：新增 {{ lastImportResult.imported }} 部，刷新
            {{ lastImportResult.updated }} 部，共 {{ lastImportResult.total }} 部；自动预隐藏
            {{ lastImportResult.autoHidden }} 部，提前开播
            {{ lastImportResult.earlyPremiereCount }} 部<template
              v-if="lastImportResult.skippedR18 > 0"
            >，已自动过滤 {{ lastImportResult.skippedR18 }} 部里番</template
            >。自动预隐藏的条目可在「仅隐藏」中随时恢复。
          </div>
        </NAlert>
        <p class="mt-3 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
          Bangumi 搜索每页最多返回 20 条，导入会自动翻页（安全上限 500 部）并按开播日期升序排列；同时自动补查开季前 14 天先行开播、且已打上本季标签的番剧。已存在的番剧会刷新标题、海报、标签等元数据，同时保留你之前设置的隐藏状态与管理员备注。
        </p>
      </NCard>

      <NCard :bordered="false">
        <template #header>
          <span class="text-base font-semibold">按 Bangumi ID 手动添加</span>
        </template>
        <div class="flex flex-wrap items-center gap-3">
          <NInput
            v-model:value="addBgmid"
            class="min-w-[160px] flex-1"
            placeholder="输入 Bangumi 番剧 ID，例如 502875"
            @keyup.enter="handleAddOption"
          />
          <NButton type="primary" :loading="adding" @click="handleAddOption">
            添加候选
          </NButton>
        </div>
        <p class="mt-3 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
          从 Bangumi 获取单部番剧信息并加入当前投票；若已存在则刷新元数据并自动取消隐藏。前台投票页不会直接请求 Bangumi 实时接口。
        </p>
      </NCard>
    </div>

    <!-- 候选列表 -->
    <NCard :bordered="false">
      <template #header>
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span class="text-base font-semibold">候选新番管理</span>
          <span class="text-xs text-gray-500 dark:text-gray-400">
            共 {{ detail.options.length }} 部 · 显示 {{ visibleCount }} 部 · 隐藏
            {{ hiddenCount }} 部
          </span>
        </div>
      </template>
      <template #header-extra>
        <div class="flex items-center gap-2">
          <span v-if="refreshing" class="text-xs text-gray-400">刷新中…</span>
          <NButton size="small" secondary @click="openCustomModal">
            添加自定义作品
          </NButton>
        </div>
      </template>

      <!-- 搜索与筛选 -->
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div class="relative w-full lg:max-w-xs">
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
          >
            <path
              fill-rule="evenodd"
              d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9Z"
              clip-rule="evenodd"
            />
          </svg>
          <input
            v-model="searchQuery"
            type="text"
            placeholder="搜索标题 / 原名 / BGM ID / 标签"
            class="w-full rounded-control border-0 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-zinc-800 dark:text-zinc-100"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex rounded-control bg-[#ECEEF1] p-1 dark:bg-zinc-800">
            <button
              v-for="item in filterOptions"
              :key="item.value"
              type="button"
              class="rounded-control px-3 py-1.5 text-xs font-medium transition"
              :class="
                visibilityFilter === item.value
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                  : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              "
              @click="visibilityFilter = item.value"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
      </div>

      <!-- 平台 / 标签筛选与筛选结果批量操作 -->
      <div
        v-if="detail.options.length > 0"
        class="mt-3 flex flex-col gap-2 rounded-card bg-white/70 px-3 py-2 dark:bg-zinc-800/60 xl:flex-row xl:items-center xl:justify-between"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-gray-500 dark:text-gray-400">平台</span>
          <NSelect
            v-model:value="platformFilter"
            :options="platformFilterOptions"
            size="small"
            class="w-[150px]"
          />
          <span class="text-xs text-gray-500 dark:text-gray-400">标签</span>
          <NSelect
            v-model:value="tagFilter"
            :options="tagFilterOptions"
            size="small"
            clearable
            placeholder="全部标签"
            class="w-[160px]"
          />
          <span class="text-xs text-gray-500 dark:text-gray-400">
            筛选出
            <strong class="tabular-nums text-gray-800 dark:text-zinc-100">
              {{ filteredOptions.length }}
            </strong>
            部
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <NButton
            size="small"
            secondary
            :disabled="filteredVisibleCount === 0 || busy"
            :loading="batchBusy && batchAction === 'hide-filtered'"
            @click="handleFilteredVisibility(true)"
          >
            隐藏筛选结果（{{ filteredVisibleCount }}）
          </NButton>
          <NButton
            size="small"
            secondary
            :disabled="filteredHiddenCount === 0 || busy"
            :loading="batchBusy && batchAction === 'show-filtered'"
            @click="handleFilteredVisibility(false)"
          >
            显示筛选结果（{{ filteredHiddenCount }}）
          </NButton>
        </div>
      </div>

      <!-- 批量操作栏 -->
      <div
        class="mt-3 flex flex-wrap items-center gap-2 rounded-card bg-white/70 px-3 py-2 dark:bg-zinc-800/60"
      >
        <span class="mr-1 text-xs text-gray-500 dark:text-gray-400">
          已选 <strong class="tabular-nums text-gray-800 dark:text-zinc-100">{{ selectedIds.length }}</strong> 项
        </span>
        <button
          type="button"
          class="rounded-control px-2.5 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
          @click="toggleSelectAll"
        >
          {{ allVisibleSelected ? "取消全选" : "全选当前列表" }}
        </button>
        <span class="h-4 w-px bg-gray-200 dark:bg-zinc-700"></span>
        <NButton
          size="small"
          secondary
          :disabled="selectedIds.length === 0 || busy"
          :loading="batchBusy && batchAction === 'hide'"
          @click="handleBatchVisibility(true)"
        >
          隐藏所选
        </NButton>
        <NButton
          size="small"
          secondary
          :disabled="selectedIds.length === 0 || busy"
          :loading="batchBusy && batchAction === 'show'"
          @click="handleBatchVisibility(false)"
        >
          显示所选
        </NButton>
        <NButton
          v-if="selectedIds.length > 0"
          size="small"
          quaternary
          :disabled="busy"
          @click="selectedIds = []"
        >
          清空选择
        </NButton>
      </div>

      <!-- 候选行 -->
      <div v-if="filteredOptions.length === 0" class="mt-4 rounded-card bg-white/60 px-4 py-10 dark:bg-zinc-800/40">
        <NEmpty
          :description="
            detail.options.length === 0
              ? '还没有候选番剧，先在上方导入或按 ID 添加'
              : '没有符合当前筛选条件的候选番'
          "
        />
      </div>
      <div v-else class="mt-3 space-y-2">
        <div
          v-for="option in filteredOptions"
          :key="option.id"
          class="flex flex-col gap-2.5 rounded-card bg-white/70 p-3 transition dark:bg-zinc-800/60 sm:flex-row sm:items-center sm:gap-3"
          :class="option.hidden ? 'opacity-80' : ''"
        >
          <div class="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <input
              type="checkbox"
              class="h-4 w-4 shrink-0 accent-blue-600"
              :checked="selectedIds.includes(option.id)"
              :aria-label="`选择 ${option.title}`"
              @change="toggleSelected(option.id)"
            />
            <div class="h-[64px] w-[46px] shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-700">
              <UniLazyImage :src="option.poster" :alt="option.title" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="line-clamp-1 text-sm font-medium text-gray-900 dark:text-zinc-100">
                  {{ option.title }}
                </span>
                 <span
                   v-if="option.hidden"
                   class="shrink-0 rounded-pill bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-400/15 dark:text-amber-300"
                 >
                   已隐藏
                 </span>
                 <span
                   v-else
                   class="shrink-0 rounded-pill bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
                 >
                   展示中
                 </span>
                 <span
                   v-if="option.bgmid === null"
                   class="shrink-0 rounded-pill bg-violet-500/10 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-400/15 dark:text-violet-300"
                 >
                   自定义
                 </span>
                 <span
                   v-if="option.adminNote"
                   class="shrink-0 rounded-pill bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
                 >
                   管理员备注
                 </span>
               </div>
               <div class="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">
                 <template v-if="option.bgmid !== null">BGM #{{ option.bgmid }} · </template>
                 <span v-if="option.originalTitle">{{ option.originalTitle }}</span>
                 <span v-if="option.originalTitle && (option.airDate || option.platform)"> · </span>
                 <span v-if="option.airDate">{{ option.airDate }}</span>
                 <span v-if="option.airDate && option.platform"> · </span>
                 <span v-if="option.platform">{{ option.platform }}</span>
               </div>
               <div
                 v-if="option.adminNote"
                 class="mt-1 line-clamp-1 text-xs text-blue-700 dark:text-blue-300"
               >
                 {{ option.adminNote }}
               </div>
               <div v-if="option.tags.length > 0" class="mt-1.5 flex flex-wrap gap-1">
                 <span
                   v-for="tag in option.tags.slice(0, 3)"
                   :key="tag"
                   class="rounded-xs bg-black/5 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-zinc-300"
                 >
                   {{ tag }}
                 </span>
               </div>
            </div>
          </div>

          <div class="flex items-center justify-between gap-2 pl-7 sm:justify-end sm:pl-0">
            <div class="mr-1 text-right">
              <div class="text-base font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                {{ option.voteCount }}
              </div>
              <div class="text-[11px] leading-none text-gray-500 dark:text-gray-400">票</div>
            </div>
            <NButton size="small" secondary :disabled="busy" @click="openEditModal(option)">
              编辑 / 备注
            </NButton>
            <NButton
              size="small"
              secondary
              :disabled="busy"
              :loading="singleBusyId === option.id"
              @click="handleToggleSingle(option)"
            >
              {{ option.hidden ? "显示" : "隐藏" }}
            </NButton>
            <NButton size="small" secondary :disabled="busy" @click="askRemoveOption(option)">
              移除
            </NButton>
          </div>
        </div>
      </div>
    </NCard>

    <!-- 自定义作品 / 编辑候选 -->
    <UniModal
      v-model:show="optionEditorOpen"
      :title="optionEditorMode === 'create' ? '添加自定义作品' : '编辑候选 / 管理员备注'"
      :subtitle="
        optionEditorMode === 'create'
          ? '无 Bangumi 数据也可加入候选；自定义作品会标记「自定义」角标'
          : optionEditorTarget?.title || ''
      "
      size="xl"
      :max-width="720"
      :mask-closable="!optionEditorSubmitting"
      :close-on-esc="!optionEditorSubmitting"
    >
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="sm:col-span-2">
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">标题 *</div>
          <NInput
            v-model:value="optionForm.title"
            :maxlength="255"
            placeholder="必填，例如：某部自定义作品"
          />
        </label>
        <label>
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">原名</div>
          <NInput
            v-model:value="optionForm.originalTitle"
            :maxlength="255"
            placeholder="选填"
          />
        </label>
        <label>
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">平台</div>
          <NInput
            v-model:value="optionForm.platform"
            :maxlength="32"
            placeholder="TV / WEB / 剧场版"
          />
        </label>
        <label class="sm:col-span-2">
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">封面图链接</div>
          <NInput
            v-model:value="optionForm.poster"
            :maxlength="500"
            placeholder="https://…，非 Bangumi 域名会原样展示，留空则显示占位图"
          />
        </label>
        <label>
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">开播日期</div>
          <NInput
            v-model:value="optionForm.airDate"
            :maxlength="10"
            placeholder="YYYY-MM-DD 或 YYYY-MM"
          />
        </label>
        <label>
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">标签</div>
          <NInput
            v-model:value="optionForm.tagsText"
            placeholder="用逗号或换行分隔，例如：原创, 奇幻"
          />
        </label>
        <label class="sm:col-span-2">
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">简介</div>
          <NInput
            v-model:value="optionForm.summary"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 5 }"
            :maxlength="5000"
            placeholder="选填"
          />
        </label>
        <label class="sm:col-span-2">
          <div class="mb-1 text-xs text-gray-500 dark:text-gray-400">
            管理员备注（前台简介弹窗可见）
          </div>
          <NInput
            v-model:value="optionForm.adminNote"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 4 }"
            :maxlength="500"
            placeholder="例如：网飞 1 月先行 / 分割两季度 / 官宣延期风险"
          />
        </label>
      </div>
      <template #footer>
        <NButton
          secondary
          :disabled="optionEditorSubmitting"
          @click="optionEditorOpen = false"
        >
          取消
        </NButton>
        <NButton
          type="primary"
          :loading="optionEditorSubmitting"
          @click="submitOptionEditor"
        >
          {{ optionEditorMode === "create" ? "添加作品" : "保存修改" }}
        </NButton>
      </template>
    </UniModal>

    <!-- 移除确认弹窗 -->
    <UniModal
      v-model:show="removeModalOpen"
      title="移除候选番"
      size="sm"
      :mask-closable="!removeSubmitting"
      :close-on-esc="!removeSubmitting"
    >
      <template v-if="removeTarget">
        <div class="text-sm leading-relaxed text-gray-700 dark:text-zinc-200">
          确定要移除「<span class="font-medium">{{ removeTarget.title }}</span>」（{{
            removeTarget.bgmid === null ? "自定义作品" : `BGM #${removeTarget.bgmid}`
          }}）吗？
        </div>
        <div
          v-if="removeTarget.voteCount > 0"
          class="mt-3 rounded-control bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-700 dark:bg-amber-400/10 dark:text-amber-300"
        >
          该候选已有 {{ removeTarget.voteCount }} 票，移除后将同时清理这些投票记录，且不可恢复。
        </div>
        <div v-else class="mt-3 text-xs text-gray-500 dark:text-gray-400">
          移除此操作不可恢复。
        </div>
      </template>
      <template #footer>
        <NButton secondary :disabled="removeSubmitting" @click="removeModalOpen = false">
          取消
        </NButton>
        <NButton
          secondary
          type="error"
          :loading="removeSubmitting"
          @click="confirmRemoveOption"
        >
          {{ removeTarget && removeTarget.voteCount > 0 ? "确认强制移除" : "确认移除" }}
        </NButton>
      </template>
    </UniModal>
  </div>
</template>

<script lang="ts" setup>
import type {
  AdminVoteImportResult,
  AdminVoteOption,
  AdminVotePollDetailData,
} from "@lavaanime/shared";
import { seasonNameOfMonth } from "@lavaanime/shared";
import { parseVoteTagInput } from "~/utils/vote-admin";

const props = withDefaults(
  defineProps<{
    detail: AdminVotePollDetailData;
    refreshing?: boolean;
  }>(),
  { refreshing: false }
);

const emit = defineEmits<{ refresh: [] }>();
const message = useMessage();

const importYear = ref<number | null>(props.detail.poll.seasonYear);
const importMonth = ref<number>(props.detail.poll.seasonMonth);
const autoHideNonJapanTvWeb = ref(true);
const importing = ref(false);
const lastImportResult = ref<AdminVoteImportResult | null>(null);

const addBgmid = ref("");
const adding = ref(false);

const IMPORT_REQUEST_TIMEOUT_MS = 60_000;

const searchQuery = ref("");
const visibilityFilter = ref<"all" | "visible" | "hidden">("all");
const platformFilter = ref<PlatformFilter>("all");
const tagFilter = ref<string | null>(null);
const selectedIds = ref<number[]>([]);

const busy = ref(false);
const singleBusyId = ref<number | null>(null);
const batchBusy = ref(false);
const batchAction = ref<
  "hide" | "show" | "hide-filtered" | "show-filtered" | null
>(null);

const removeModalOpen = ref(false);
const removeTarget = ref<AdminVoteOption | null>(null);
const removeSubmitting = ref(false);

const optionEditorOpen = ref(false);
const optionEditorMode = ref<"create" | "edit">("create");
const optionEditorTarget = ref<AdminVoteOption | null>(null);
const optionEditorSubmitting = ref(false);
const optionForm = reactive({
  title: "",
  originalTitle: "",
  poster: "",
  airDate: "",
  platform: "",
  tagsText: "",
  summary: "",
  adminNote: "",
});

const monthOptions = [1, 4, 7, 10].map((month) => ({
  label: `${month} 月（${seasonNameOfMonth(month)}）`,
  value: month,
}));

type PlatformGroup = "TV" | "WEB" | "剧场版" | "OVA" | "其他";
type PlatformFilter = "all" | PlatformGroup;

const PLATFORM_ORDER: PlatformGroup[] = ["TV", "WEB", "剧场版", "OVA", "其他"];
const TAG_FILTER_LIMIT = 12;

const filterOptions: Array<{ label: string; value: "all" | "visible" | "hidden" }> = [
  { label: "全部", value: "all" },
  { label: "仅显示", value: "visible" },
  { label: "仅隐藏", value: "hidden" },
];

function platformGroupOf(platform: string | null): PlatformGroup {
  const value = platform?.trim().toLowerCase();
  if (!value) return "其他";
  if (value === "tv" || value === "tva" || value === "电视动画" || value === "電視動畫") {
    return "TV";
  }
  if (value === "web" || value === "网络动画" || value === "網絡動畫") return "WEB";
  if (value === "ova" || value === "oad") return "OVA";
  if (
    value === "剧场版" ||
    value === "劇場版" ||
    value === "动画电影" ||
    value === "動畫電影" ||
    value === "映画" ||
    value === "电影" ||
    value === "电影版"
  ) {
    return "剧场版";
  }
  return "其他";
}

const platformCounts = computed(() => {
  const counts = new Map<PlatformGroup, number>();
  for (const option of props.detail.options) {
    const group = platformGroupOf(option.platform);
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return counts;
});

const platformFilterOptions = computed(() => {
  const options: Array<{ label: string; value: PlatformFilter }> = [
    { label: `全部平台（${props.detail.options.length}）`, value: "all" },
  ];
  for (const group of PLATFORM_ORDER) {
    const count = platformCounts.value.get(group) ?? 0;
    if (count > 0) options.push({ label: `${group}（${count}）`, value: group });
  }
  return options;
});

const tagFilterOptions = computed(() => {
  const counts = new Map<string, number>();
  for (const option of props.detail.options) {
    for (const tag of option.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hans-CN"))
    .slice(0, TAG_FILTER_LIMIT)
    .map(([tag, count]) => ({ label: `${tag}（${count}）`, value: tag }));
});

const visibleCount = computed(
  () => props.detail.options.filter((option) => !option.hidden).length
);
const hiddenCount = computed(
  () => props.detail.options.filter((option) => option.hidden).length
);

const filteredOptions = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  return props.detail.options.filter((option) => {
    if (visibilityFilter.value === "visible" && option.hidden) return false;
    if (visibilityFilter.value === "hidden" && !option.hidden) return false;
    if (
      platformFilter.value !== "all" &&
      platformGroupOf(option.platform) !== platformFilter.value
    ) {
      return false;
    }
    if (tagFilter.value && !option.tags.includes(tagFilter.value)) return false;
    if (query) {
      const haystack = `${option.title} ${option.originalTitle ?? ""} ${
        option.bgmid ?? ""
      } ${option.tags.join(" ")}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
});

const filteredVisibleCount = computed(
  () => filteredOptions.value.filter((option) => !option.hidden).length
);
const filteredHiddenCount = computed(
  () => filteredOptions.value.filter((option) => option.hidden).length
);

const allVisibleSelected = computed(
  () =>
    filteredOptions.value.length > 0 &&
    filteredOptions.value.every((option) => selectedIds.value.includes(option.id))
);

watch(
  () => props.detail.poll.id,
  (pollId) => {
    if (!pollId) return;
    importYear.value = props.detail.poll.seasonYear;
    importMonth.value = props.detail.poll.seasonMonth;
    lastImportResult.value = null;
    searchQuery.value = "";
    visibilityFilter.value = "all";
    platformFilter.value = "all";
    tagFilter.value = null;
    selectedIds.value = [];
  }
);

watch(
  () => props.detail.options.map((option) => option.id),
  (ids) => {
    const idSet = new Set(ids);
    selectedIds.value = selectedIds.value.filter((id) => idSet.has(id));
    if (
      platformFilter.value !== "all" &&
      !platformFilterOptions.value.some(
        (option) => option.value === platformFilter.value
      )
    ) {
      platformFilter.value = "all";
    }
    if (
      tagFilter.value &&
      !tagFilterOptions.value.some((option) => option.value === tagFilter.value)
    ) {
      tagFilter.value = null;
    }
  }
);

function toggleSelected(optionId: number) {
  const index = selectedIds.value.indexOf(optionId);
  if (index === -1) selectedIds.value = [...selectedIds.value, optionId];
  else selectedIds.value = selectedIds.value.filter((id) => id !== optionId);
}

function toggleSelectAll() {
  if (allVisibleSelected.value) {
    const visibleSet = new Set(filteredOptions.value.map((option) => option.id));
    selectedIds.value = selectedIds.value.filter((id) => !visibleSet.has(id));
    return;
  }
  const merged = new Set(selectedIds.value);
  for (const option of filteredOptions.value) merged.add(option.id);
  selectedIds.value = [...merged];
}

function errorMessage(error: any, fallback: string) {
  return error?.response?.data?.message || error?.message || fallback;
}

async function handleImport() {
  if (!importYear.value || !importMonth.value) {
    message.warning("请选择导入的年份与季度");
    return;
  }
  importing.value = true;
  try {
    const response = await api.post(
      "/v2/admin/vote/import-bangumi",
      {
        pollId: props.detail.poll.id,
        year: Math.floor(importYear.value),
        month: importMonth.value,
        autoHideNonJapanTvWeb: autoHideNonJapanTvWeb.value,
      },
      { noCatch: true, timeout: IMPORT_REQUEST_TIMEOUT_MS } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "导入失败");
    }
    const result = response.data.data as AdminVoteImportResult;
    lastImportResult.value = result;
    const parts = [
      `新增 ${result.imported} 部`,
      `刷新 ${result.updated} 部`,
      `自动预隐藏 ${result.autoHidden} 部`,
      `提前开播 ${result.earlyPremiereCount} 部`,
    ];
    if (result.skippedR18 > 0) {
      parts.push(`已自动过滤 ${result.skippedR18} 部里番`);
    }
    message.success(
      `导入完成：${parts.join("，")}。${
        result.autoHidden > 0
          ? "自动预隐藏的条目可在「仅隐藏」中随时恢复。"
          : ""
      }`,
      { duration: 8000 }
    );
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "导入失败，请稍后重试"));
  } finally {
    importing.value = false;
  }
}

function resetOptionForm() {
  optionForm.title = "";
  optionForm.originalTitle = "";
  optionForm.poster = "";
  optionForm.airDate = "";
  optionForm.platform = "";
  optionForm.tagsText = "";
  optionForm.summary = "";
  optionForm.adminNote = "";
}

function openCustomModal() {
  optionEditorMode.value = "create";
  optionEditorTarget.value = null;
  resetOptionForm();
  optionEditorOpen.value = true;
}

function openEditModal(option: AdminVoteOption) {
  optionEditorMode.value = "edit";
  optionEditorTarget.value = option;
  optionForm.title = option.title;
  optionForm.originalTitle = option.originalTitle ?? "";
  optionForm.poster = option.poster ?? "";
  optionForm.airDate = option.airDate ?? "";
  optionForm.platform = option.platform ?? "";
  optionForm.tagsText = option.tags.join(", ");
  optionForm.summary = option.summary;
  optionForm.adminNote = option.adminNote;
  optionEditorOpen.value = true;
}

async function submitOptionEditor() {
  const title = optionForm.title.trim();
  if (!title) {
    message.warning("请填写作品标题");
    return;
  }
  const payload = {
    pollId: props.detail.poll.id,
    title,
    originalTitle: optionForm.originalTitle.trim() || null,
    poster: optionForm.poster.trim() || null,
    airDate: optionForm.airDate.trim() || null,
    platform: optionForm.platform.trim() || null,
    tags: parseVoteTagInput(optionForm.tagsText),
    summary: optionForm.summary,
    adminNote: optionForm.adminNote.trim(),
  };
  optionEditorSubmitting.value = true;
  try {
    const isCreate = optionEditorMode.value === "create";
    const response = await api.post(
      isCreate ? "/v2/admin/vote/option/create-custom" : "/v2/admin/vote/option/update",
      isCreate
        ? payload
        : { ...payload, optionId: optionEditorTarget.value?.id },
      { noCatch: true } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "保存失败");
    }
    message.success(isCreate ? "已添加自定义作品" : "候选信息已更新");
    optionEditorOpen.value = false;
    optionEditorTarget.value = null;
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "保存失败，请稍后重试"));
  } finally {
    optionEditorSubmitting.value = false;
  }
}

async function handleAddOption() {
  const raw = String(addBgmid.value).trim();
  const bgmid = Number(raw);
  if (!raw || !Number.isInteger(bgmid) || bgmid <= 0) {
    message.warning("请输入有效的 Bangumi 番剧 ID");
    return;
  }
  adding.value = true;
  try {
    const response = await api.post(
      "/v2/admin/vote/add-option",
      { pollId: props.detail.poll.id, bgmid },
      { noCatch: true } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "添加失败");
    }
    message.success(response.data?.message || "已添加候选番");
    addBgmid.value = "";
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "添加失败，请稍后重试"));
  } finally {
    adding.value = false;
  }
}

async function requestVisibility(optionIds: number[], hidden: boolean) {
  const response = await api.post(
    "/v2/admin/vote/option/visibility",
    { pollId: props.detail.poll.id, optionIds, hidden },
    { noCatch: true } as any
  );
  if (response.data?.code !== 200) {
    throw new Error(response.data?.message || "操作失败");
  }
}

async function handleToggleSingle(option: AdminVoteOption) {
  if (busy.value) return;
  busy.value = true;
  singleBusyId.value = option.id;
  try {
    await requestVisibility([option.id], !option.hidden);
    message.success(option.hidden ? `已显示「${option.title}」` : `已隐藏「${option.title}」`);
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "操作失败，请稍后重试"));
  } finally {
    busy.value = false;
    singleBusyId.value = null;
  }
}

async function handleFilteredVisibility(hidden: boolean) {
  if (busy.value) return;
  const targets = filteredOptions.value.filter(
    (option) => option.hidden !== hidden
  );
  if (targets.length === 0) {
    message.info(hidden ? "当前筛选结果已全部隐藏" : "当前筛选结果已全部显示");
    return;
  }
  busy.value = true;
  batchBusy.value = true;
  batchAction.value = hidden ? "hide-filtered" : "show-filtered";
  try {
    await requestVisibility(
      targets.map((option) => option.id),
      hidden
    );
    message.success(`${hidden ? "已隐藏" : "已显示"} ${targets.length} 部候选番`);
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "批量操作失败，请稍后重试"));
  } finally {
    busy.value = false;
    batchBusy.value = false;
    batchAction.value = null;
  }
}

async function handleBatchVisibility(hidden: boolean) {
  if (selectedIds.value.length === 0 || busy.value) return;
  busy.value = true;
  batchBusy.value = true;
  batchAction.value = hidden ? "hide" : "show";
  try {
    const ids = [...selectedIds.value];
    await requestVisibility(ids, hidden);
    message.success(
      `${hidden ? "已隐藏" : "已显示"} ${ids.length} 部候选番`
    );
    selectedIds.value = [];
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "批量操作失败，请稍后重试"));
  } finally {
    busy.value = false;
    batchBusy.value = false;
    batchAction.value = null;
  }
}

function askRemoveOption(option: AdminVoteOption) {
  removeTarget.value = option;
  removeModalOpen.value = true;
}

async function confirmRemoveOption() {
  const target = removeTarget.value;
  if (!target) return;
  removeSubmitting.value = true;
  try {
    const force = target.voteCount > 0;
    const response = await api.post(
      "/v2/admin/vote/option/remove",
      { pollId: props.detail.poll.id, optionId: target.id, force },
      { noCatch: true } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "移除失败");
    }
    message.success(
      force
        ? `已移除「${target.title}」，并清理 ${target.voteCount} 票`
        : `已移除「${target.title}」`
    );
    removeModalOpen.value = false;
    removeTarget.value = null;
    selectedIds.value = selectedIds.value.filter((id) => id !== target.id);
    emit("refresh");
  } catch (error: any) {
    message.error(errorMessage(error, "移除失败，请稍后重试"));
  } finally {
    removeSubmitting.value = false;
  }
}
</script>
