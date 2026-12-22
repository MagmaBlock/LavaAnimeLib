<template>
  <div class="text-gray-900 dark:text-zinc-100">
    <!-- 列表视图 -->
    <template v-if="!workspaceOpen">
      <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div class="px-1">
          <div class="text-sm text-gray-500 dark:text-gray-400">内容运营</div>
          <h1 class="mt-0.5 text-xl font-semibold">新番投票管理</h1>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
            管理站内季度新番收录投票，支持从 Bangumi 导入候选、隐藏/移除候选、实时查看票数与用户备注。
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <NButton secondary :loading="listLoading" @click="loadPolls">
            刷新列表
          </NButton>
          <NButton
            secondary
            :disabled="!latestPoll"
            :loading="latestPoll ? cloneLoadingId === latestPoll.id : false"
            @click="latestPoll && startClone(latestPoll.id)"
          >
            复制上期创建
          </NButton>
          <NButton type="primary" @click="openCreateBlank">
            新建投票
          </NButton>
        </div>
      </div>

      <NCard :bordered="false">
        <template #header>
          <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span class="text-base font-semibold">全部投票期次</span>
            <span class="text-xs text-gray-500 dark:text-gray-400">
              共 {{ polls.length }} 期
            </span>
          </div>
        </template>

        <div v-if="listLoading && polls.length === 0" class="grid place-items-center py-16">
          <NSpin size="large" />
        </div>
        <div v-else-if="listError" class="flex flex-col items-center justify-center py-12 text-center">
          <div class="text-sm text-gray-600 dark:text-gray-300">{{ listError }}</div>
          <NButton secondary class="mt-3" @click="loadPolls">重新加载</NButton>
        </div>
        <div v-else-if="polls.length === 0" class="py-12">
          <NEmpty description="还没有投票期次，点击右上角「新建投票」开始创建">
            <template #extra>
              <NButton type="primary" class="mt-2" @click="openCreateBlank">
                新建投票
              </NButton>
            </template>
          </NEmpty>
        </div>
        <div v-else class="space-y-2.5">
          <div
            v-for="poll in polls"
            :key="poll.id"
            class="rounded-card bg-white/70 p-4 transition dark:bg-zinc-800/60"
          >
            <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-base font-semibold text-gray-900 dark:text-zinc-100">
                    {{ poll.title }}
                  </h3>
                  <span
                    class="rounded-pill px-2 py-0.5 text-[11px] font-medium"
                    :class="pollBadgeClass(poll)"
                  >
                    {{ pollBadgeLabel(poll) }}
                  </span>
                  <span
                    v-if="poll.showOnHome"
                    class="rounded-pill bg-black/5 px-2 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-zinc-300"
                  >
                    首页展示
                  </span>
                  <span
                    v-if="poll.showOnIndex"
                    class="rounded-pill bg-black/5 px-2 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-zinc-300"
                  >
                    索引页海报墙
                  </span>
                </div>

                <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                  <span>
                    {{ poll.seasonYear }}年{{ poll.seasonMonth }}月 ·
                    {{ seasonNameOfMonth(poll.seasonMonth) }}新番
                  </span>
                  <span>{{ formatVoteDateTime(poll.startTime) }} ~ {{ formatVoteDateTime(poll.endTime) }}</span>
                  <span>每人最多选 {{ poll.maxVotes }} 部</span>
                  <span v-if="poll.plannedCount !== null">前 {{ poll.plannedCount }} 名参考线</span>
                </div>

                <div class="mt-2.5 flex flex-wrap gap-2 text-xs">
                  <span class="rounded-control bg-[#ECEEF1] px-2.5 py-1 text-gray-700 dark:bg-zinc-700/70 dark:text-zinc-200">
                    候选 {{ poll.optionCount }} 部 · 显示 {{ poll.visibleOptionCount }} 部
                  </span>
                  <span class="rounded-control bg-[#ECEEF1] px-2.5 py-1 text-gray-700 dark:bg-zinc-700/70 dark:text-zinc-200">
                    参与 {{ poll.totalVoters }} 人
                  </span>
                  <span class="rounded-control bg-[#ECEEF1] px-2.5 py-1 text-gray-500 dark:bg-zinc-700/70 dark:text-zinc-300">
                    更新于 {{ formatVoteDateTime(poll.updatedAt) }}
                  </span>
                </div>
              </div>

              <div class="flex shrink-0 flex-wrap items-center gap-2">
                <NButton type="primary" size="small" @click="openWorkspace(poll.id)">
                  管理
                </NButton>
                <NButton
                  secondary
                  size="small"
                  :loading="cloneLoadingId === poll.id"
                  :disabled="Boolean(cloneLoadingId) && cloneLoadingId !== poll.id"
                  @click="startClone(poll.id)"
                >
                  复制创建
                </NButton>
                <NButton secondary type="error" size="small" @click="askDelete(poll)">
                  删除
                </NButton>
              </div>
            </div>
          </div>
        </div>
      </NCard>
    </template>

    <!-- 工作台视图 -->
    <template v-else>
      <div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <button
            type="button"
            class="mb-1.5 inline-flex items-center gap-1 text-xs font-medium text-gray-500 transition hover:text-gray-800 dark:text-gray-400 dark:hover:text-zinc-200"
            @click="backToList"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" class="h-3.5 w-3.5">
              <path
                fill-rule="evenodd"
                d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z"
                clip-rule="evenodd"
              />
            </svg>
            返回投票列表
          </button>
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-xl font-semibold">
              {{ workspaceMode === "create" ? "新建投票" : detail?.poll.title || "投票管理" }}
            </h1>
            <span
              v-if="workspaceMode === 'create' && createState?.cloneFromPollId"
              class="rounded-pill bg-blue-600/10 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
            >
              基于模板 #{{ createState.cloneFromPollId }} 创建
            </span>
            <span
              v-else-if="workspaceMode === 'edit' && detail"
              class="rounded-pill px-2.5 py-1 text-[11px] font-medium"
              :class="pollBadgeClass(detail.poll)"
            >
              {{ pollBadgeLabel(detail.poll) }}
            </span>
          </div>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
            {{
              workspaceMode === "create"
                ? "填写基础配置并创建投票后，即可继续导入候选新番、配置入口展示与查看实时排行。"
                : "在「基本配置」调整规则与展示入口，在「候选新番管理」导入或隐藏候选番，在「实时排行与用户备注」查看结果。"
            }}
          </p>
        </div>
        <div v-if="workspaceMode === 'edit' && currentPollId" class="flex shrink-0 flex-wrap items-center gap-2">
          <div
            v-if="detail && activeTab !== 'basic'"
            class="inline-flex items-center gap-2 rounded-control bg-[#ECEEF1] px-3 py-2 text-xs font-medium text-gray-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            <span>实时公开票数</span>
            <NSwitch
              size="small"
              :value="detail.poll.showLiveVotes"
              :loading="togglingLiveVotes"
              :disabled="togglingLiveVotes"
              @update:value="toggleLiveVotes"
            />
          </div>
          <NButton
            v-if="activeTab !== 'basic'"
            secondary
            :loading="detailRefreshing"
            @click="refreshDetail"
          >
            刷新数据
          </NButton>
          <NuxtLink
            :to="detail ? buildAdminVoteFrontPath(detail.poll) : `/vote/${currentPollId}`"
            target="_blank"
            class="inline-flex items-center gap-1.5 rounded-control bg-[#ECEEF1] px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-[#E2E5E9] active:scale-95 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {{ detail?.poll.status === "draft" ? "预览前台页面" : "查看前台页面" }}
            <svg viewBox="0 0 20 20" fill="currentColor" class="h-3.5 w-3.5 opacity-70">
              <path
                fill-rule="evenodd"
                d="M4.25 5.5a.75.75 0 0 0-.75.75v8.5c0 .414.336.75.75.75h8.5a.75.75 0 0 0 .75-.75v-4a.75.75 0 0 1 1.5 0v4A2.25 2.25 0 0 1 12.75 17h-8.5A2.25 2.25 0 0 1 2 14.75v-8.5A2.25 2.25 0 0 1 4.25 4h5a.75.75 0 0 1 0 1.5h-5Z"
                clip-rule="evenodd"
              />
              <path
                fill-rule="evenodd"
                d="M6.194 12.753a.75.75 0 0 1 .75-.75h.75a.75.75 0 0 1 0 1.5h-.75a.75.75 0 0 1-.75-.75Z"
                clip-rule="evenodd"
              />
            </svg>
          </NuxtLink>
        </div>
      </div>

      <!-- 工作台标签页 -->
      <div class="mb-4 flex max-w-full items-center gap-1 overflow-x-auto rounded-control bg-[#ECEEF1] p-1 dark:bg-zinc-800 sm:w-fit">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-3 py-1.5 text-xs font-medium transition sm:text-sm"
          :class="[
            activeTab === tab.key
              ? 'bg-white text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
              : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200',
            tab.key !== 'basic' && workspaceMode === 'create'
              ? 'cursor-not-allowed opacity-50'
              : '',
          ]"
          :disabled="tab.key !== 'basic' && workspaceMode === 'create'"
          @click="selectTab(tab.key)"
        >
          <span>{{ tab.label }}</span>
          <span
            v-if="tab.key === 'options' && detail && workspaceMode === 'edit'"
            class="rounded-pill bg-black/5 px-1.5 py-0.5 text-[10px] tabular-nums text-gray-500 dark:bg-white/10 dark:text-zinc-300"
          >
            {{ detail.options.length }}
          </span>
          <span
            v-if="tab.key === 'results' && detail && workspaceMode === 'edit'"
            class="rounded-pill bg-black/5 px-1.5 py-0.5 text-[10px] tabular-nums text-gray-500 dark:bg-white/10 dark:text-zinc-300"
          >
            {{ detail.totalVoters }}
          </span>
        </button>
      </div>

      <!-- 基本配置 -->
      <template v-if="activeTab === 'basic'">
        <AdminVotePollForm
          :key="formKey"
          :mode="workspaceMode"
          :initial="formInitial"
          :saving="savingForm"
          :visible-option-count="
            detail ? detail.options.filter((option) => !option.hidden).length : 0
          "
          @submit="handleSavePoll"
        >
          <template #actions>
            <NButton secondary :disabled="savingForm" @click="backToList">
              {{ workspaceMode === "create" ? "取消" : "返回列表" }}
            </NButton>
          </template>
        </AdminVotePollForm>
      </template>

      <!-- 候选与排行需要已保存的投票 -->
      <template v-else>
        <div v-if="detailLoading" class="grid place-items-center rounded-card bg-[#F4F5F7] py-20 dark:bg-zinc-900">
          <NSpin size="large" />
        </div>
        <div
          v-else-if="detailError || !detail"
          class="flex flex-col items-center justify-center rounded-card bg-[#F4F5F7] py-16 text-center dark:bg-zinc-900"
        >
          <div class="text-sm text-gray-600 dark:text-gray-300">
            {{ detailError || "投票详情加载失败" }}
          </div>
          <div class="mt-3 flex items-center gap-2">
            <NButton secondary @click="currentPollId && loadDetail(currentPollId)">重试</NButton>
            <NButton secondary @click="backToList">返回列表</NButton>
          </div>
        </div>
        <AdminVoteOptionsPanel
          v-else-if="activeTab === 'options'"
          :detail="detail"
          :refreshing="detailRefreshing"
          @refresh="refreshDetail"
        />
        <AdminVoteResultsPanel
          v-else-if="activeTab === 'results'"
          :detail="detail"
          :refreshing="detailRefreshing"
          @refresh="refreshDetail"
        />
      </template>
    </template>

    <!-- 删除确认弹窗 -->
    <UniModal
      v-model:show="deleteModalOpen"
      title="删除投票期次"
      size="sm"
      :mask-closable="!deleting"
      :close-on-esc="!deleting"
      @after-leave="deleteTarget = null"
    >
      <template v-if="deleteTarget">
        <div class="text-sm leading-relaxed text-gray-700 dark:text-zinc-200">
          确定要删除「<span class="font-medium">{{ deleteTarget.title }}</span>」吗？
        </div>
        <div
          class="mt-3 rounded-control bg-red-500/10 px-3 py-2.5 text-xs leading-relaxed text-red-700 dark:bg-red-500/15 dark:text-red-300"
        >
          将同时删除该期全部候选番（{{ deleteTarget.optionCount }} 部）、用户投票与备注（{{
            deleteTarget.totalVoters
          }}
          人参与），且不可恢复。
        </div>
      </template>
      <template #footer>
        <NButton secondary :disabled="deleting" @click="deleteModalOpen = false">
          取消
        </NButton>
        <NButton secondary type="error" :loading="deleting" @click="confirmDelete">
          确认删除
        </NButton>
      </template>
    </UniModal>
  </div>
</template>

<script lang="ts" setup>
import type {
  AdminVotePollDetailData,
  AdminVotePollSummary,
  VotePollWithPhase,
} from "@lavaanime/shared";
import {
  buildSeasonVoteTitle,
  resolveVotePhase,
  seasonNameOfMonth,
  VOTE_DEFAULT_MAX_VOTES,
  VOTE_DEFAULT_PLANNED_COUNT,
} from "@lavaanime/shared";
 import {
  buildAdminVoteFrontPath,
  buildDefaultVoteTimes,
  formatVoteDateTime,
  suggestNextSeasonVote,
  type AdminVoteSavePayload,
  type VoteFormInitial,
} from "~/utils/vote-admin";

definePageMeta({
  layout: "admin",
});

const message = useMessage();
const route = useRoute();
const router = useRouter();

const polls = ref<AdminVotePollSummary[]>([]);
const listLoading = ref(false);
const listError = ref("");

const workspaceOpen = ref(false);
const workspaceMode = ref<"create" | "edit">("edit");
const currentPollId = ref<number | null>(null);
const activeTab = ref<"basic" | "options" | "results">("basic");

const detail = ref<AdminVotePollDetailData | null>(null);
const detailLoading = ref(false);
const detailRefreshing = ref(false);
const detailError = ref("");

const savingForm = ref(false);
const formReloadKey = ref(0);

const createSeq = ref(0);
const createState = ref<{
  cloneFromPollId?: number;
  base?: AdminVotePollDetailData;
} | null>(null);
const cloneLoadingId = ref<number | null>(null);

const deleteModalOpen = ref(false);
const deleteTarget = ref<AdminVotePollSummary | null>(null);
const deleting = ref(false);
const togglingLiveVotes = ref(false);

const latestPoll = computed(() => polls.value[0] ?? null);

const tabs: Array<{ key: "basic" | "options" | "results"; label: string }> = [
  { key: "basic", label: "基本配置" },
  { key: "options", label: "候选新番管理" },
  { key: "results", label: "实时排行与用户备注" },
];

const formKey = computed(() =>
  workspaceMode.value === "create"
    ? `create-${createSeq.value}`
    : `edit-${detail.value?.poll.id ?? 0}-${formReloadKey.value}`
);

const createInitial = computed<VoteFormInitial>(() => {
  const base = createState.value?.base?.poll ?? null;
  const season = suggestNextSeasonVote(
    base ? { seasonYear: base.seasonYear, seasonMonth: base.seasonMonth } : null,
    new Date()
  );
  const times = buildDefaultVoteTimes();
  if (base) {
    return {
      cloneFromPollId: base.id,
      title: buildSeasonVoteTitle(season.year, season.month),
      seasonYear: season.year,
      seasonMonth: season.month,
      description: base.description,
      guideLinks: base.guideLinks.map((link) => ({ ...link })),
      maxVotes: base.maxVotes,
      plannedCount: base.plannedCount,
      startTime: times.startTime,
      endTime: times.endTime,
      status: "draft",
      showOnHome: base.showOnHome,
      showOnIndex: base.showOnIndex,
      showLiveVotes: base.showLiveVotes,
    };
  }
  return {
    title: buildSeasonVoteTitle(season.year, season.month),
    seasonYear: season.year,
    seasonMonth: season.month,
    description: "",
    guideLinks: [],
    maxVotes: VOTE_DEFAULT_MAX_VOTES,
    plannedCount: VOTE_DEFAULT_PLANNED_COUNT,
    startTime: times.startTime,
    endTime: times.endTime,
    status: "draft",
    showOnHome: true,
    showOnIndex: true,
    showLiveVotes: true,
  };
});

const formInitial = computed<VoteFormInitial>(() => {
  if (workspaceMode.value === "create") return createInitial.value;
  if (!detail.value) return {};
  const poll = detail.value.poll;
  return {
    id: poll.id,
    title: poll.title,
    seasonYear: poll.seasonYear,
    seasonMonth: poll.seasonMonth,
    description: poll.description,
    guideLinks: poll.guideLinks.map((link) => ({ ...link })),
    maxVotes: poll.maxVotes,
    plannedCount: poll.plannedCount,
    startTime: poll.startTime,
    endTime: poll.endTime,
    status: poll.status,
    showOnHome: poll.showOnHome,
    showOnIndex: poll.showOnIndex,
    showLiveVotes: poll.showLiveVotes,
  };
});

function errorMessage(error: any, fallback: string) {
  return error?.response?.data?.message || error?.message || fallback;
}

function pollBadgeLabel(poll: VotePollWithPhase) {
  if (poll.status === "draft") return "草稿";
  const phase = resolveVotePhase(poll);
  if (phase === "open") return "进行中";
  if (phase === "upcoming") return "即将开始";
  return "已截止";
}

function pollBadgeClass(poll: VotePollWithPhase) {
  if (poll.status === "draft") {
    return "bg-zinc-500/10 text-zinc-600 dark:bg-zinc-400/15 dark:text-zinc-300";
  }
  const phase = resolveVotePhase(poll);
  if (phase === "open") {
    return "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
  }
  if (phase === "upcoming") {
    return "bg-amber-500/10 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300";
  }
  return "bg-zinc-500/10 text-zinc-600 dark:bg-zinc-400/15 dark:text-zinc-300";
}

function selectTab(key: "basic" | "options" | "results") {
  if (key !== "basic" && workspaceMode.value === "create") {
    message.info("请先保存基本配置创建投票");
    return;
  }
  activeTab.value = key;
}

async function loadPolls() {
  listLoading.value = true;
  listError.value = "";
  try {
    const response = await api.get("/v2/admin/vote/list", {
      noCatch: true,
    } as any);
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "加载投票列表失败");
    }
    polls.value = (response.data.data ?? []) as AdminVotePollSummary[];
  } catch (error: any) {
    listError.value = errorMessage(error, "加载投票列表失败");
  } finally {
    listLoading.value = false;
  }
}

async function loadDetail(pollId: number, options: { silent?: boolean } = {}) {
  if (!options.silent) {
    detailLoading.value = true;
    detailError.value = "";
    detail.value = null;
  } else {
    detailRefreshing.value = true;
  }
  try {
    const response = await api.get("/v2/admin/vote/detail", {
      params: { id: pollId },
      noCatch: true,
    } as any);
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "加载投票详情失败");
    }
    detail.value = response.data.data as AdminVotePollDetailData;
    detailError.value = "";
  } catch (error: any) {
    if (options.silent) {
      message.error(errorMessage(error, "刷新数据失败"));
    } else {
      detailError.value = errorMessage(error, "加载投票详情失败");
    }
  } finally {
    if (options.silent) detailRefreshing.value = false;
    else detailLoading.value = false;
  }
}

function refreshDetail() {
  if (!currentPollId.value) return;
  void loadDetail(currentPollId.value, { silent: true });
}

function resetWorkspaceState() {
  detail.value = null;
  detailError.value = "";
  activeTab.value = "basic";
  currentPollId.value = null;
  createState.value = null;
}

function openWorkspace(pollId: number) {
  workspaceOpen.value = true;
  workspaceMode.value = "edit";
  resetWorkspaceState();
  currentPollId.value = pollId;
  if (route.query.poll !== String(pollId)) {
    void router.replace({ path: route.path, query: { ...route.query, poll: String(pollId) } });
  }
  void loadDetail(pollId);
}

function openCreateBlank() {
  workspaceOpen.value = true;
  workspaceMode.value = "create";
  resetWorkspaceState();
  createSeq.value += 1;
  createState.value = {};
  if (route.query.poll) {
    void router.replace({ path: route.path, query: {} });
  }
}

async function startClone(sourcePollId: number) {
  if (cloneLoadingId.value) return;
  cloneLoadingId.value = sourcePollId;
  try {
    const response = await api.get("/v2/admin/vote/detail", {
      params: { id: sourcePollId },
      noCatch: true,
    } as any);
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "读取模板投票失败");
    }
    const source = response.data.data as AdminVotePollDetailData;
    workspaceOpen.value = true;
    workspaceMode.value = "create";
    resetWorkspaceState();
    createSeq.value += 1;
    createState.value = {
      cloneFromPollId: sourcePollId,
      base: source,
    };
    if (route.query.poll) {
      void router.replace({ path: route.path, query: {} });
    }
  } catch (error: any) {
    message.error(errorMessage(error, "读取模板投票失败"));
  } finally {
    cloneLoadingId.value = null;
  }
}

function backToList() {
  workspaceOpen.value = false;
  resetWorkspaceState();
  if (route.query.poll) {
    void router.replace({ path: route.path, query: {} });
  }
}

async function toggleLiveVotes(value: boolean) {
  const poll = detail.value?.poll;
  if (!poll || togglingLiveVotes.value) return;
  togglingLiveVotes.value = true;
  try {
    const response = await api.post(
      "/v2/admin/vote/save",
      {
        id: poll.id,
        title: poll.title,
        seasonYear: poll.seasonYear,
        seasonMonth: poll.seasonMonth,
        description: poll.description,
        guideLinks: poll.guideLinks,
        maxVotes: poll.maxVotes,
        plannedCount: poll.plannedCount,
        startTime: poll.startTime,
        endTime: poll.endTime,
        status: poll.status,
        showOnHome: poll.showOnHome,
        showOnIndex: poll.showOnIndex,
        showLiveVotes: value,
      },
      { noCatch: true } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "切换失败");
    }
    poll.showLiveVotes = value;
    message.success(
      value
        ? "已开启实时公开投票量"
        : "已关闭实时公开投票量，投票期间前台不显示票数与人数"
    );
  } catch (error: any) {
    message.error(errorMessage(error, "切换实时公开投票量失败"));
  } finally {
    togglingLiveVotes.value = false;
  }
}

async function handleSavePoll(payload: AdminVoteSavePayload) {
  savingForm.value = true;
  try {
    const response = await api.post("/v2/admin/vote/save", payload, {
      noCatch: true,
    } as any);
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "保存失败");
    }
    const savedId = Number(response.data.data?.id);
    if (!savedId || !Number.isInteger(savedId)) {
      throw new Error("保存成功但未返回投票期次 ID");
    }
    const wasCreate = workspaceMode.value === "create";
    message.success(wasCreate ? "投票已创建" : "配置已保存");
    await loadPolls();
    workspaceMode.value = "edit";
    createState.value = null;
    currentPollId.value = savedId;
    detail.value = null;
    formReloadKey.value += 1;
    if (route.query.poll !== String(savedId)) {
      void router.replace({ path: route.path, query: { ...route.query, poll: String(savedId) } });
    }
    await loadDetail(savedId);
    if (wasCreate && !detailError.value) {
      activeTab.value = "options";
    }
  } catch (error: any) {
    message.error(errorMessage(error, "保存失败，请稍后重试"));
  } finally {
    savingForm.value = false;
  }
}

function askDelete(poll: AdminVotePollSummary) {
  deleteTarget.value = poll;
  deleteModalOpen.value = true;
}

async function confirmDelete() {
  const target = deleteTarget.value;
  if (!target) return;
  deleting.value = true;
  try {
    const response = await api.post(
      "/v2/admin/vote/delete",
      { id: target.id },
      { noCatch: true } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "删除失败");
    }
    message.success(`已删除「${target.title}」`);
    deleteModalOpen.value = false;
    if (currentPollId.value === target.id) backToList();
    await loadPolls();
  } catch (error: any) {
    message.error(errorMessage(error, "删除失败，请稍后重试"));
  } finally {
    deleting.value = false;
  }
}

watch(
  () => route.query.poll,
  (value) => {
    const pollId = Number(value);
    if (Number.isInteger(pollId) && pollId > 0) {
      if (!workspaceOpen.value || currentPollId.value !== pollId) {
        workspaceOpen.value = true;
        workspaceMode.value = "edit";
        resetWorkspaceState();
        currentPollId.value = pollId;
        void loadDetail(pollId);
      }
      return;
    }
    if (workspaceOpen.value && workspaceMode.value === "edit") {
      workspaceOpen.value = false;
      resetWorkspaceState();
    }
  }
);

onMounted(async () => {
  await loadPolls();
  const initialPollId = Number(route.query.poll);
  if (Number.isInteger(initialPollId) && initialPollId > 0) {
    openWorkspace(initialPollId);
  }
});

useHead({ title: "新番投票管理" });
</script>
