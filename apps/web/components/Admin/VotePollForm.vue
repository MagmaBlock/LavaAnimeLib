<template>
  <div class="grid gap-4 xl:grid-cols-5">
    <!-- 基础信息 + 导视链接 -->
    <NCard :bordered="false" class="xl:col-span-3">
      <template #header>
        <span class="text-base font-semibold">基础信息</span>
      </template>

      <div class="space-y-4">
        <div>
          <div class="mb-1.5 flex items-center justify-between gap-2">
            <span class="text-xs font-medium text-gray-600 dark:text-gray-300">
              投票标题 <span class="text-red-500">*</span>
            </span>
            <button
              type="button"
              class="text-xs font-medium text-blue-600 transition hover:text-blue-700 dark:text-blue-400"
              @click="applySuggestedTitle"
            >
              使用赛季标准标题
            </button>
          </div>
          <NInput
            v-model:value="title"
            maxlength="200"
            show-count
            placeholder="例如：2027年1月冬季新番收录投票"
          />
        </div>

        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
              年份 <span class="text-red-500">*</span>
            </div>
            <NInputNumber
              v-model:value="seasonYear"
              :min="2000"
              :max="2100"
              :precision="0"
              :show-button="false"
              class="w-full"
              placeholder="2027"
            />
          </div>
          <div>
            <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
              季度 <span class="text-red-500">*</span>
            </div>
            <NSelect v-model:value="seasonMonth" :options="monthOptions" />
          </div>
          <div class="col-span-2 sm:col-span-1">
            <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
              每人最多可选
            </div>
            <NInputNumber
              v-model:value="maxVotes"
              :min="1"
              :max="VOTE_MAX_SELECTABLE_LIMIT"
              :precision="0"
              class="w-full"
            />
          </div>
        </div>

        <div>
          <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
            说明文案 / 投票规则
          </div>
          <NInput
            v-model:value="description"
            type="textarea"
            :rows="4"
            maxlength="5000"
            show-count
            placeholder="填写投票规则、收录说明等，会展示在投票页说明区"
          />
        </div>

        <div class="rounded-card bg-white/60 p-3 dark:bg-zinc-800/50">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-sm font-medium text-gray-800 dark:text-zinc-100">
                收录参考线（前 N 名）
              </div>
              <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                截止后的排行页会在对应名次后展示「前 N 名参考线」，不展示拟收录徽标
              </div>
            </div>
            <NSwitch v-model:value="plannedEnabled" />
          </div>
          <div v-if="plannedEnabled" class="mt-3 flex items-center gap-2">
            <span class="text-sm text-gray-600 dark:text-gray-300">前</span>
            <NInputNumber
              v-model:value="plannedCount"
              :min="1"
              :max="500"
              :precision="0"
              class="!w-[110px]"
            />
            <span class="text-sm text-gray-600 dark:text-gray-300">名参考线</span>
          </div>
        </div>

        <div class="border-t border-black/5 pt-4 dark:border-white/10">
          <div class="mb-2.5 flex items-center justify-between gap-2">
            <div>
              <div class="text-sm font-medium text-gray-800 dark:text-zinc-100">导视链接</div>
              <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                展示在投票页说明区右侧，点击后在新标签页打开（Bangumi / laPlace / YuC / B站 等）
              </div>
            </div>
            <NButton
              secondary
              size="small"
              :disabled="guideLinks.length >= 20"
              @click="addGuideLink"
            >
              添加链接
            </NButton>
          </div>

          <div v-if="guideLinks.length === 0" class="rounded-card bg-white/60 px-4 py-5 text-center text-xs text-gray-500 dark:bg-zinc-800/50 dark:text-gray-400">
            暂未配置导视链接
          </div>
          <div v-else class="space-y-2">
            <div
              v-for="(link, index) in guideLinks"
              :key="index"
              class="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto]"
            >
              <NInput
                v-model:value="link.title"
                maxlength="100"
                placeholder="链接标题（如 Bangumi 导视）"
              />
              <NInput
                v-model:value="link.url"
                maxlength="500"
                placeholder="https://..."
              />
              <NButton secondary size="small" class="sm:self-center" @click="removeGuideLink(index)">
                移除
              </NButton>
            </div>
          </div>
        </div>
      </div>
    </NCard>

    <!-- 时间、状态与展示 -->
    <NCard :bordered="false" class="xl:col-span-2">
      <template #header>
        <span class="text-base font-semibold">时间与展示</span>
      </template>

      <div class="space-y-4">
        <div>
          <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
            开始时间 <span class="text-red-500">*</span>
          </div>
          <input
            v-model="startLocal"
            type="datetime-local"
            class="w-full rounded-control border-0 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-zinc-800 dark:text-zinc-100 dark:[color-scheme:dark]"
          />
        </div>
        <div>
          <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">
            截止时间 <span class="text-red-500">*</span>
          </div>
          <input
            v-model="endLocal"
            type="datetime-local"
            class="w-full rounded-control border-0 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-zinc-800 dark:text-zinc-100 dark:[color-scheme:dark]"
          />
          <p class="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
            截止时间必须晚于开始时间；到达截止时间后页面会自动切换为票数排行模式
          </p>
        </div>

        <div>
          <div class="mb-1.5 text-xs font-medium text-gray-600 dark:text-gray-300">状态</div>
          <NSelect v-model:value="status" :options="statusOptions" />
          <p class="mt-1.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            <template v-if="status === 'draft'">草稿：仅在后台可见，前台不会展示该期投票。</template>
            <template v-else-if="status === 'open'">
              开放中：在开始时间至截止时间之间允许投票；未到开始时间时前台显示「即将开始」。
            </template>
            <template v-else>已截止：立即关闭投票并展示最终排行。</template>
          </p>
        </div>

        <div class="space-y-2.5 border-t border-black/5 pt-4 dark:border-white/10">
          <div class="flex items-center justify-between gap-3 rounded-control bg-white/60 px-3 py-2.5 dark:bg-zinc-800/50">
            <div>
              <div class="text-sm font-medium text-gray-800 dark:text-zinc-100">首页展示入口</div>
              <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                开放中或开始前 14 天内在首页顶部展示紧凑海报墙入口
              </div>
            </div>
            <NSwitch v-model:value="showOnHome" />
          </div>
          <div class="flex items-center justify-between gap-3 rounded-control bg-white/60 px-3 py-2.5 dark:bg-zinc-800/50">
            <div>
              <div class="text-sm font-medium text-gray-800 dark:text-zinc-100">
                索引页展示海报墙
              </div>
              <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                在番剧索引页顶部展示斜向动态海报墙入口
              </div>
            </div>
            <NSwitch v-model:value="showOnIndex" />
          </div>
          <div class="flex items-center justify-between gap-3 rounded-control bg-white/60 px-3 py-2.5 dark:bg-zinc-800/50">
            <div>
              <div class="text-sm font-medium text-gray-800 dark:text-zinc-100">实时公开投票量</div>
              <div class="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                关闭后投票期间用户端不显示各番票数、参与人数与按票数排序，截止后自动公布完整排行
              </div>
            </div>
            <NSwitch v-model:value="showLiveVotes" />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 border-t border-black/5 pt-4 dark:border-white/10">
          <slot name="actions" />
          <NButton type="primary" :loading="saving" @click="handleSubmit">
            {{ mode === "create" ? "创建投票" : "保存配置" }}
          </NButton>
        </div>
      </div>
    </NCard>
  </div>
</template>

<script lang="ts" setup>
import type { VoteGuideLink, VotePollStatus } from "@lavaanime/shared";
import {
  seasonNameOfMonth,
  VOTE_DEFAULT_MAX_VOTES,
  VOTE_DEFAULT_PLANNED_COUNT,
  VOTE_MAX_SELECTABLE_LIMIT,
} from "@lavaanime/shared";
import {
  buildDefaultVoteTitle,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
  type AdminVoteSavePayload,
  type VoteFormInitial,
} from "~/utils/vote-admin";

const props = withDefaults(
  defineProps<{
    mode: "create" | "edit";
    initial: VoteFormInitial;
    saving?: boolean;
  }>(),
  { saving: false }
);

const emit = defineEmits<{ submit: [payload: AdminVoteSavePayload] }>();
const message = useMessage();

const nowYear = new Date().getFullYear();
const title = ref(props.initial.title ?? "");
const seasonYear = ref<number | null>(
  props.initial.seasonYear ?? nowYear
);
const seasonMonth = ref<number>(props.initial.seasonMonth ?? 1);
const description = ref(props.initial.description ?? "");
const maxVotes = ref<number | null>(
  props.initial.maxVotes ?? VOTE_DEFAULT_MAX_VOTES
);
const plannedEnabled = ref(props.initial.plannedCount !== null);
const plannedCount = ref<number | null>(
  props.initial.plannedCount ?? VOTE_DEFAULT_PLANNED_COUNT
);
const startLocal = ref(toDateTimeLocalValue(props.initial.startTime));
const endLocal = ref(toDateTimeLocalValue(props.initial.endTime));
const status = ref<VotePollStatus>(props.initial.status ?? "draft");
const showOnHome = ref(props.initial.showOnHome ?? true);
const showOnIndex = ref(props.initial.showOnIndex ?? true);
const showLiveVotes = ref(props.initial.showLiveVotes ?? true);
const guideLinks = ref<VoteGuideLink[]>(
  (props.initial.guideLinks ?? []).map((link) => ({ ...link }))
);

const monthOptions = [1, 4, 7, 10].map((month) => ({
  label: `${month} 月（${seasonNameOfMonth(month)}）`,
  value: month,
}));

const statusOptions = [
  { label: "草稿", value: "draft" },
  { label: "开放中", value: "open" },
  { label: "已截止", value: "closed" },
];

function applySuggestedTitle() {
  const year = seasonYear.value;
  if (!year || !Number.isFinite(year)) {
    message.warning("请先填写年份");
    return;
  }
  title.value = buildDefaultVoteTitle(Math.floor(year), seasonMonth.value);
}

function addGuideLink() {
  if (guideLinks.value.length >= 20) {
    message.warning("导视链接最多 20 个");
    return;
  }
  guideLinks.value.push({ title: "", url: "" });
}

function removeGuideLink(index: number) {
  guideLinks.value.splice(index, 1);
}

function handleSubmit() {
  const trimmedTitle = title.value.trim();
  if (!trimmedTitle) {
    message.warning("请填写投票标题");
    return;
  }
  const year = seasonYear.value;
  if (!year || !Number.isInteger(year) || year < 2000 || year > 2100) {
    message.warning("年份需在 2000 到 2100 之间");
    return;
  }
  const startTime = fromDateTimeLocalValue(startLocal.value);
  const endTime = fromDateTimeLocalValue(endLocal.value);
  if (!startTime || !endTime) {
    message.warning("请填写完整的起止时间");
    return;
  }
  if (new Date(endTime).getTime() <= new Date(startTime).getTime()) {
    message.warning("截止时间必须晚于开始时间");
    return;
  }
  const max = maxVotes.value;
  if (
    max === null ||
    !Number.isInteger(max) ||
    max < 1 ||
    max > VOTE_MAX_SELECTABLE_LIMIT
  ) {
    message.warning(`最多可选数需在 1 到 ${VOTE_MAX_SELECTABLE_LIMIT} 之间`);
    return;
  }
  let planned: number | null = null;
  if (plannedEnabled.value) {
    const count = plannedCount.value;
    if (!count || !Number.isInteger(count) || count < 1 || count > 500) {
      message.warning("参考线名次需为 1 到 500 之间的整数");
      return;
    }
    planned = Math.floor(count);
  }

  const normalizedLinks: VoteGuideLink[] = [];
  for (const link of guideLinks.value) {
    const linkTitle = link.title.trim();
    const url = link.url.trim();
    if (!linkTitle && !url) continue;
    if (!linkTitle || !url) {
      message.warning("请补全导视链接的标题和地址");
      return;
    }
    normalizedLinks.push({ title: linkTitle, url });
  }

  const payload: AdminVoteSavePayload = {
    ...(props.mode === "edit" && props.initial.id ? { id: props.initial.id } : {}),
    title: trimmedTitle,
    seasonYear: year,
    seasonMonth: seasonMonth.value,
    description: description.value,
    guideLinks: normalizedLinks,
    maxVotes: max,
    plannedCount: planned,
    startTime,
    endTime,
    status: status.value,
    showOnHome: showOnHome.value,
    showOnIndex: showOnIndex.value,
    showLiveVotes: showLiveVotes.value,
  };
  if (props.mode === "create" && props.initial.cloneFromPollId) {
    payload.cloneFromPollId = props.initial.cloneFromPollId;
  }
  emit("submit", payload);
}
</script>
