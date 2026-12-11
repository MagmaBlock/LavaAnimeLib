<template>
  <div class="pb-2">
    <div class="grid grid-cols-2 gap-3 mb-4 md:grid-cols-4 md:gap-4">
      <NCard :bordered="false" class="!rounded-xl" size="small">
        <div class="text-xs text-gray-500 dark:text-gray-400 mb-1">有效视频</div>
        <div class="text-xl font-bold text-gray-800 dark:text-gray-200">
          {{ summary.totalVideos.toLocaleString() }}
        </div>
      </NCard>
      <NCard :bordered="false" class="!rounded-xl" size="small">
        <div class="text-xs text-gray-500 dark:text-gray-400 mb-1">已探测</div>
        <div class="text-xl font-bold text-green-600 dark:text-green-400">
          {{ probedCount.toLocaleString() }}
        </div>
      </NCard>
      <NCard :bordered="false" class="!rounded-xl" size="small">
        <div class="text-xs text-gray-500 dark:text-gray-400 mb-1">未探测</div>
        <div class="text-xl font-bold text-gray-800 dark:text-gray-200">
          {{ summary.statusCounts.unprobed.toLocaleString() }}
        </div>
      </NCard>
      <NCard :bordered="false" class="!rounded-xl" size="small">
        <div class="text-xs text-gray-500 dark:text-gray-400 mb-1">不支持 / 失败</div>
        <div class="text-xl font-bold text-amber-600 dark:text-amber-400">
          {{ (summary.statusCounts.unsupported + summary.statusCounts.failed).toLocaleString() }}
        </div>
      </NCard>
    </div>

    <NCard :bordered="false" class="!rounded-xl mb-4" size="small">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div class="text-sm font-medium text-gray-800 dark:text-gray-200">自动探测设置</div>
        <div class="flex items-center gap-2 text-xs text-gray-400">
          <span :class="summary.drip.running ? 'text-green-500' : 'text-gray-400'">●</span>
          <span>滴灌{{ summary.drip.running ? '运行中' : summary.drip.enabled ? '已启用' : '已停用' }}</span>
          <span>·</span>
          <span>上次 {{ summary.drip.lastRunAt ? dayjs(summary.drip.lastRunAt).format('MM-DD HH:mm') : '尚未运行' }}</span>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-4 lg:grid-cols-[1fr_1fr_170px_170px_auto] lg:items-end">
        <div class="space-y-2">
          <div class="text-sm font-medium text-gray-700 dark:text-gray-300">新番入库自动探测</div>
          <div class="flex h-9 items-center">
            <NSwitch v-model:value="settings.autoProbeOnSync" />
          </div>
        </div>
        <div class="space-y-2">
          <div class="text-sm font-medium text-gray-700 dark:text-gray-300">老番低速滴灌</div>
          <div class="flex h-9 items-center">
            <NSwitch v-model:value="settings.dripEnabled" />
          </div>
        </div>
        <div class="space-y-2">
          <div class="text-sm font-medium text-gray-700 dark:text-gray-300">间隔（分钟）</div>
          <NInputNumber v-model:value="settings.dripIntervalMinutes" :min="10" :max="1440" class="!w-full" />
        </div>
        <div class="space-y-2">
          <div class="text-sm font-medium text-gray-700 dark:text-gray-300">每轮数量</div>
          <NInputNumber v-model:value="settings.dripBatchSize" :min="1" :max="100" class="!w-full" />
        </div>
        <div class="col-span-2 lg:col-span-1">
          <NButton secondary :loading="savingSettings" @click="saveSettings">保存设置</NButton>
        </div>
      </div>

      <div v-if="summary.videoCodecs.length || summary.audioCodecs.length" class="mt-4 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 dark:border-zinc-800">
        <span class="text-xs text-gray-400">常见编码</span>
        <NTag v-for="item in summary.videoCodecs.slice(0, 5)" :key="`v-${item.codec}`" size="small" type="info" :bordered="false">
          {{ item.codec.toUpperCase() }} · {{ item.count }}
        </NTag>
        <NTag v-for="item in summary.audioCodecs.slice(0, 4)" :key="`a-${item.codec}`" size="small" :bordered="false">
          {{ item.codec.toUpperCase() }} · {{ item.count }}
        </NTag>
      </div>
    </NCard>

    <NCard :bordered="false" class="!rounded-xl">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <NSelect
          v-model:value="driveId"
          :options="driveOptions"
          placeholder="全部节点"
          clearable
          class="!w-40"
          @update:value="applyFilters"
        />
        <NInput
          v-model:value="search"
          placeholder="搜索文件名或路径..."
          clearable
          class="!max-w-xs"
          @keyup.enter="applyFilters"
        />
        <NButton secondary :loading="listLoading" @click="applyFilters">搜索</NButton>
        <NSelect
          v-model:value="status"
          :options="statusOptions"
          class="!w-28"
          @update:value="applyFilters"
        />
        <div class="ml-auto flex flex-wrap gap-2">
          <NButton
            secondary
            size="small"
            :loading="batching === 'unprobed'"
            @click="runBatch('unprobed')"
          >
            小批量探测未探测
          </NButton>
          <NButton
            secondary
            size="small"
            :loading="batching === 'failed'"
            @click="runBatch('failed')"
          >
            重试失败
          </NButton>
        </div>
      </div>

      <NDataTable
        remote
        :loading="listLoading"
        :columns="columns"
        :data="items"
        :pagination="pagination"
        :row-key="(row: FileProbeAdminItem) => row.id"
        :single-line="false"
        size="small"
        :scroll-x="900"
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </NCard>
  </div>
</template>

<script lang="ts" setup>
import { h } from "vue";
import { NButton, NTag, type DataTableColumns } from "naive-ui";
import dayjs from "dayjs";
import type {
  DriveRecord,
  FileProbeAdminItem,
  FileProbeAdminSettings,
  FileProbeAdminSummary,
  FileProbeAdminStatus,
} from "@lavaanime/shared";

const message = useMessage();

const summary = ref<FileProbeAdminSummary>({
  totalVideos: 0,
  statusCounts: { ok: 0, partial: 0, unsupported: 0, failed: 0, unprobed: 0 },
  videoCodecs: [],
  audioCodecs: [],
  drip: {
    enabled: true,
    intervalMinutes: 60,
    batchSize: 20,
    running: false,
    lastRunAt: null,
    lastRunProcessed: 0,
    lastRunSuccess: 0,
    lastRunFailed: 0,
  },
});
const settings = reactive<FileProbeAdminSettings>({
  autoProbeOnSync: true,
  dripEnabled: true,
  dripIntervalMinutes: 60,
  dripBatchSize: 20,
});

const driveOptions = ref<{ label: string; value: string }[]>([]);
const driveId = ref<string | null>(null);
const search = ref("");
const status = ref<FileProbeAdminStatus | "all">("all");
const items = ref<FileProbeAdminItem[]>([]);
const listLoading = ref(false);
const savingSettings = ref(false);
const batching = ref<"unprobed" | "failed" | null>(null);
const refreshingKey = ref<string | null>(null);

const pagination = reactive({
  page: 1,
  pageSize: 20,
  itemCount: 0,
  showSizePicker: true,
  pageSizes: [20, 50],
});

const statusOptions = [
  { label: "全部状态", value: "all" },
  { label: "已探测", value: "ok" },
  { label: "部分", value: "partial" },
  { label: "未探测", value: "unprobed" },
  { label: "不支持", value: "unsupported" },
  { label: "失败", value: "failed" },
];

const probedCount = computed(
  () => summary.value.statusCounts.ok + summary.value.statusCounts.partial,
);

const statusMeta: Record<
  FileProbeAdminStatus,
  { text: string; type: "success" | "info" | "warning" | "error" | "default" }
> = {
  ok: { text: "已探测", type: "success" },
  partial: { text: "部分", type: "info" },
  unsupported: { text: "不支持", type: "warning" },
  failed: { text: "失败", type: "error" },
  unprobed: { text: "未探测", type: "default" },
};

const columns = computed<DataTableColumns<FileProbeAdminItem>>(() => [
  {
    title: "文件名",
    key: "name",
    minWidth: 260,
    ellipsis: { tooltip: true },
    render(row) {
      return h("div", { class: "min-w-0" }, [
        h("div", { class: "truncate text-gray-800 dark:text-gray-200" }, row.name),
        h("div", { class: "truncate font-mono text-xs text-gray-400" }, row.path),
      ]);
    },
  },
  {
    title: "节点",
    key: "driveName",
    width: 120,
    ellipsis: { tooltip: true },
  },
  {
    title: "状态",
    key: "status",
    width: 90,
    render(row) {
      const meta = statusMeta[row.status];
      return h(
        NTag,
        { size: "small", type: meta.type, bordered: false, title: row.error ?? undefined },
        () => meta.text,
      );
    },
  },
  {
    title: "视频",
    key: "videoSummary",
    width: 130,
    render(row) {
      return row.videoSummary
        ? h(NTag, { size: "small", type: "info", bordered: false }, () => row.videoSummary)
        : h("span", { class: "text-gray-300" }, "-");
    },
  },
  {
    title: "音频",
    key: "audioSummary",
    width: 110,
    render(row) {
      return row.audioSummary
        ? h(NTag, { size: "small", bordered: false }, () => row.audioSummary)
        : h("span", { class: "text-gray-300" }, "-");
    },
  },
  {
    title: "字幕",
    key: "subtitleSummary",
    width: 80,
    render(row) {
      return row.subtitleSummary ?? h("span", { class: "text-gray-300" }, "-");
    },
  },
  {
    title: "探测时间",
    key: "probedAt",
    width: 150,
    render(row) {
      return row.probedAt
        ? dayjs(row.probedAt).format("YYYY-MM-DD HH:mm")
        : h("span", { class: "text-gray-300" }, "-");
    },
  },
  {
    title: "操作",
    key: "actions",
    width: 80,
    render(row) {
      const key = `${row.driveId}\u0000${row.path}`;
      return h(
        NButton,
        {
          size: "tiny",
          quaternary: true,
          loading: refreshingKey.value === key,
          onClick: () => refreshOne(row),
        },
        () => "重探",
      );
    },
  },
]);

async function loadSummary() {
  try {
    const result = await api.get("/v2/admin/file-probe/summary");
    if (result.data?.code === 200) summary.value = result.data.data;
  } catch (_error) {
    // 概览不是关键路径，保留上次数据
  }
}

async function loadSettings() {
  try {
    const result = await api.get("/v2/admin/file-probe/settings");
    if (result.data?.code === 200) {
      Object.assign(settings, result.data.data);
    }
  } catch (_error) {
    message.error("获取编码探测设置失败");
  }
}

async function saveSettings() {
  savingSettings.value = true;
  try {
    const result = await api.post("/v2/admin/file-probe/settings", {
      autoProbeOnSync: settings.autoProbeOnSync,
      dripEnabled: settings.dripEnabled,
      dripIntervalMinutes: settings.dripIntervalMinutes ?? 60,
      dripBatchSize: settings.dripBatchSize ?? 20,
    });
    if (result.data?.code === 200) {
      Object.assign(settings, result.data.data);
      message.success("设置已保存");
      loadSummary();
    }
  } finally {
    savingSettings.value = false;
  }
}

async function loadDrives() {
  try {
    const result = await api.get("/v2/admin/drive/all");
    if (result.data?.code === 200) {
      driveOptions.value = (result.data.data as DriveRecord[]).map((drive) => ({
        label: drive.name,
        value: drive.id,
      }));
    }
  } catch (_error) {
    // 节点筛选失败不影响全局列表
  }
}

async function loadList() {
  listLoading.value = true;
  try {
    const params: Record<string, unknown> = {
      page: pagination.page,
      pageSize: pagination.pageSize,
      status: status.value,
    };
    if (search.value.trim()) params.search = search.value.trim();
    if (driveId.value) params.driveId = driveId.value;
    const result = await api.get("/v2/admin/file-probe/list", { params });
    if (result.data?.code === 200) {
      items.value = result.data.data.items;
      pagination.itemCount = result.data.data.total;
    }
  } catch (_error) {
    message.error("获取编码探测列表失败");
  } finally {
    listLoading.value = false;
  }
}

function applyFilters() {
  pagination.page = 1;
  loadList();
}

function handlePageChange(page: number) {
  pagination.page = page;
  loadList();
}

function handlePageSizeChange(pageSize: number) {
  pagination.pageSize = pageSize;
  pagination.page = 1;
  loadList();
}

async function refreshOne(row: FileProbeAdminItem) {
  const key = `${row.driveId}\u0000${row.path}`;
  refreshingKey.value = key;
  try {
    const result = await api.post(
      "/v2/admin/file-probe/refresh",
      { driveId: row.driveId, path: row.path },
      { timeout: 30_000 } as any,
    );
    if (result.data?.code === 200) {
      message.success("探测完成");
      await Promise.all([loadList(), loadSummary()]);
    }
  } catch (_error) {
    message.error("探测失败");
  } finally {
    refreshingKey.value = null;
  }
}

async function runBatch(scope: "unprobed" | "failed") {
  batching.value = scope;
  try {
    const result = await api.post(
      "/v2/admin/file-probe/refresh",
      { scope, limit: 20 },
      { timeout: 180_000 } as any,
    );
    if (result.data?.code === 200) {
      const data = result.data.data;
      message.success(
        `已探测 ${data.processed} 个，成功 ${data.succeeded}，失败 ${data.failed}`,
      );
      await Promise.all([loadList(), loadSummary()]);
    }
  } catch (_error) {
    message.error("批量探测失败");
  } finally {
    batching.value = null;
  }
}

onMounted(() => {
  loadDrives();
  loadSummary();
  loadSettings();
  loadList();
});
</script>
