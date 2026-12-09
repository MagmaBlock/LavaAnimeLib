<template>
  <div class="space-y-2">
    <div v-if="selectedItems.length" class="flex flex-wrap gap-2">
      <div
        v-for="item in selectedItems"
        :key="item.id"
        class="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
      >
        <div
          class="h-10 w-7 shrink-0 overflow-hidden rounded bg-gray-100 dark:bg-zinc-800"
        >
          <img
            v-if="item.poster"
            :src="item.poster"
            class="h-full w-full object-cover"
            alt=""
          />
          <div v-else class="grid h-full w-full place-items-center">
            <Icon
              icon="fluent:image-24-regular"
              width="14"
              height="14"
              class="text-gray-400"
            />
          </div>
        </div>
        <div class="min-w-0">
          <div class="max-w-[220px] truncate text-sm font-medium">
            {{ item.title }}
          </div>
          <div v-if="item.year || item.type" class="text-xs text-gray-400">
            {{ item.year }} {{ item.type }}
          </div>
        </div>
        <NButton
          size="tiny"
          quaternary
          circle
          :disabled="disabled"
          title="移除"
          @click="remove(item.id)"
        >
          <template #icon>
            <Icon icon="fluent:dismiss-12-regular" width="14" height="14" />
          </template>
        </NButton>
      </div>
    </div>

    <div class="flex items-center gap-2">
      <NButton size="small" dashed :disabled="disabled" @click="openPicker">
        <template #icon>
          <Icon icon="fluent:add-24-regular" width="16" height="16" />
        </template>
        添加番剧
      </NButton>
      <span class="text-xs text-gray-400 dark:text-gray-500">
        已选 {{ modelValue.length }} 部
      </span>
    </div>

    <NModal
      v-model:show="pickerOpen"
      preset="card"
      title="选择番剧"
      class="!w-[760px] max-w-[calc(100vw-32px)]"
      :mask-closable="false"
    >
      <div class="flex items-center gap-2">
        <NInput
          v-model:value="keyword"
          placeholder="按番剧名称 / 标题 / bgmid 搜索，纯数字可按 laID 精确匹配"
          clearable
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <NButton type="primary" :loading="searching" @click="handleSearch">
          搜索
        </NButton>
      </div>

      <div class="mt-3 max-h-[52vh] space-y-2 overflow-y-auto pr-1">
        <div
          v-if="!searching && results.length === 0"
          class="py-10 text-center text-sm text-gray-400"
        >
          没有找到番剧
        </div>
        <button
          v-for="item in results"
          :key="item.id"
          type="button"
          class="flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition"
          :class="
            isSelected(item.id)
              ? 'border-blue-500 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/30'
              : 'border-gray-200 hover:border-blue-300 hover:bg-gray-50 dark:border-zinc-700 dark:hover:border-blue-700 dark:hover:bg-zinc-800'
          "
          @click="toggle(item)"
        >
          <div
            class="h-14 w-10 shrink-0 overflow-hidden rounded bg-gray-100 dark:bg-zinc-800"
          >
            <img
              v-if="item.poster"
              :src="item.poster"
              class="h-full w-full object-cover"
              alt=""
            />
            <div v-else class="grid h-full w-full place-items-center">
              <Icon
                icon="fluent:image-24-regular"
                width="16"
                height="16"
                class="text-gray-400"
              />
            </div>
          </div>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-medium">
              {{ displayTitle(item) }}
            </div>
            <div class="truncate text-xs text-gray-400">
              {{ item.name }} · {{ item.year }} {{ item.type }}
              <template v-if="item.bgmid"> · bgmid {{ item.bgmid }}</template>
              <template v-if="item.deleted === 1"> · 已删除</template>
            </div>
          </div>
          <div
            class="flex shrink-0 items-center gap-1 text-xs"
            :class="isSelected(item.id) ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400'"
          >
            <Icon
              v-if="isSelected(item.id)"
              icon="fluent:checkmark-circle-24-filled"
              width="16"
              height="16"
            />
            {{ isSelected(item.id) ? '已添加' : '点击添加' }}
          </div>
        </button>
      </div>

      <div class="mt-3 flex items-center justify-between gap-3">
        <div class="text-xs text-gray-400">共 {{ total }} 条，已选 {{ modelValue.length }} 部</div>
        <div class="flex items-center gap-2">
          <NPagination
            :page="page"
            :page-size="pageSize"
            :item-count="total"
            :page-slot="5"
            :show-size-picker="false"
            @update:page="handlePageChange"
          />
          <NButton @click="pickerOpen = false">完成</NButton>
        </div>
      </div>
    </NModal>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";

interface AdminAnimeRow {
  id: number;
  year: string;
  type: string;
  name: string;
  bgmid: string | null;
  title: string | null;
  deleted: number;
  poster: string | null;
}

interface SelectedAnime {
  id: number;
  title: string;
  year: string;
  type: string;
  poster: string | null;
}

const props = withDefaults(
  defineProps<{
    modelValue: number[];
    disabled?: boolean;
  }>(),
  { disabled: false },
);

const emit = defineEmits<{
  "update:modelValue": [ids: number[]];
}>();

const message = useMessage();
const meta = reactive(new Map<number, SelectedAnime>());
const loadingIds = reactive(new Set<number>());

const selectedItems = computed(() =>
  props.modelValue.map(
    (id): SelectedAnime =>
      meta.get(id) ?? {
        id,
        title: loadingIds.has(id) ? "正在读取番剧标题…" : `番剧 #${id}`,
        year: "",
        type: "",
        poster: null,
      },
  ),
);

function displayTitle(item: AdminAnimeRow): string {
  return item.title?.trim() || item.name;
}

function remove(id: number) {
  emit(
    "update:modelValue",
    props.modelValue.filter((current) => current !== id),
  );
}

function add(id: number) {
  if (props.modelValue.includes(id)) return;
  emit("update:modelValue", [...props.modelValue, id]);
}

async function syncSelectedTitles() {
  const ids = props.modelValue.filter(
    (id) => !meta.has(id) && !loadingIds.has(id),
  );
  if (ids.length === 0) return;

  for (const id of ids) loadingIds.add(id);
  try {
    // 后台批量查询接口单次最多 500 个 ID，按需分批。
    for (let index = 0; index < ids.length; index += 500) {
      const chunk = ids.slice(index, index + 500);
      const response = await api.post("/v2/admin/anime/by-ids", { ids: chunk });
      const list: Array<{
        id: number;
        title?: string | null;
        deleted?: number;
        year?: string;
        type?: string;
        poster?: string | null;
      }> = Array.isArray(response.data?.data) ? response.data.data : [];

      for (const item of list) {
        meta.set(item.id, {
          id: item.id,
          title:
            item.deleted === 1
              ? `已失效的番剧（#${item.id}）`
              : item.title || `番剧 #${item.id}`,
          year: typeof item.year === "string" ? item.year : "",
          type: typeof item.type === "string" ? item.type : "",
          poster: item.poster ?? null,
        });
      }
    }
  } catch {
    // 标题读取失败时保留 #ID 兜底，不阻塞编辑。
  } finally {
    for (const id of ids) loadingIds.delete(id);
  }
}

watch(() => props.modelValue.slice(), syncSelectedTitles, { immediate: true });

// ---- 选择器 ----
const pickerOpen = ref(false);
const keyword = ref("");
const results = ref<AdminAnimeRow[]>([]);
const searching = ref(false);
const page = ref(1);
const pageSize = 10;
const total = ref(0);

function isSelected(id: number): boolean {
  return props.modelValue.includes(id);
}

function toggle(item: AdminAnimeRow) {
  if (isSelected(item.id)) {
    remove(item.id);
    return;
  }
  add(item.id);
  meta.set(item.id, {
    id: item.id,
    title: displayTitle(item),
    year: item.year,
    type: item.type,
    poster: item.poster,
  });
}

async function loadResults() {
  searching.value = true;
  try {
    const params: Record<string, unknown> = {
      page: page.value,
      pageSize,
      deleted: 0,
    };
    if (keyword.value.trim()) params.search = keyword.value.trim();
    const response = await api.get("/v2/admin/anime/list", { params });
    const data = response.data?.data as
      | { list?: AdminAnimeRow[]; total?: number }
      | undefined;
    results.value = Array.isArray(data?.list) ? data.list : [];
    total.value = Number(data?.total) || 0;
  } catch {
    results.value = [];
    total.value = 0;
    message.error("获取番剧列表失败");
  } finally {
    searching.value = false;
  }
}

function handleSearch() {
  page.value = 1;
  loadResults();
}

function handlePageChange(nextPage: number) {
  page.value = nextPage;
  loadResults();
}

function openPicker() {
  pickerOpen.value = true;
  if (results.value.length === 0) loadResults();
}
</script>
