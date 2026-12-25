<template>
  <div>
    <div class="mb-6 px-3">
      <div class="text-sm text-gray-500 dark:text-gray-400">内容管理</div>
    </div>

    <NCard :bordered="false" class="mb-4">
      <div class="flex flex-wrap items-end gap-3">
        <div class="flex-1 min-w-[220px] space-y-1.5">
          <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
            搜索
          </div>
          <NInput
            v-model:value="searchValue"
            placeholder="名称 / 标题 / bgmid；纯数字按 laID 精确 + bgmid 模糊"
            clearable
            @keyup.enter="onSearch"
            @clear="onSearch"
          />
        </div>
        <NButton secondary :loading="listLoading" @click="onSearch"
          >查询</NButton
        >
        <NButton type="primary" @click="openCreate">新建番剧</NButton>
        <NButton secondary :loading="libraryLoading" @click="openLibrarySync"
          >识别入库</NButton
        >
        <NButton secondary @click="openAudit">最近操作</NButton>
      </div>
    </NCard>

    <NCard :bordered="false">
      <NTabs
        v-model:value="activeTab"
        type="line"
        animated
        @update:value="onTabChange"
      >
        <NTabPane name="library" tab="番剧库" />
        <NTabPane name="recycle" tab="回收站" />
      </NTabs>

      <div
        v-if="activeTab === 'recycle'"
        class="mb-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div class="text-xs text-gray-400">
          已删除的番剧会保留在这里；勾选后可批量恢复。
        </div>
        <NPopconfirm @positive-click="batchRestore">
          <template #trigger>
            <NButton
              secondary
              :disabled="checkedRowKeys.length === 0"
              :loading="batchRestoring"
            >
              批量恢复（{{ checkedRowKeys.length }}）
            </NButton>
          </template>
          确认恢复选中的番剧？
        </NPopconfirm>
      </div>

      <NDataTable
        v-model:checked-row-keys="checkedRowKeys"
        remote
        :loading="listLoading"
        :columns="tableColumns"
        :data="list"
        :pagination="pagination"
        :row-key="(row: AnimeListItem) => row.id"
        :single-line="false"
        size="small"
        :scroll-x="900"
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </NCard>

    <!-- 从文件索引识别番剧 -->
    <UniModal
      v-model:show="libraryModal"
      size="xl"
      title="识别入库"
      :mask-closable="!libraryApplying && !libraryScanning"
    >
      <div class="space-y-4">
        <!-- 自动规则 -->
        <section class="surface-inset rounded-control bg-gray-200/60 p-3 dark:bg-zinc-800">
          <div class="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">自动规则</div>
              <div class="text-xs text-gray-400">每日扫描完成后按规则自动执行；手动执行不受这三个开关限制。</div>
            </div>
            <NButton class="shrink-0" size="small" :loading="libraryRulesSaving" @click="saveLibraryRules">保存规则</NButton>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="flex items-center justify-between gap-2">
              <div>
                <div class="text-sm">自动新增</div>
                <div class="text-xs text-gray-400">新出现的番剧自动入库</div>
              </div>
              <NSwitch v-model:value="libraryRules.autoAdd" />
            </div>
            <div class="flex items-center justify-between gap-2">
              <div>
                <div class="text-sm">自动恢复</div>
                <div class="text-xs text-gray-400">删过又出现的番剧自动恢复</div>
              </div>
              <NSwitch v-model:value="libraryRules.autoRestore" />
            </div>
            <div class="flex items-center justify-between gap-2">
              <div>
                <div class="text-sm">自动标记缺失</div>
                <div class="text-xs text-gray-400">扫描健康时才标记为删除</div>
              </div>
              <NSwitch v-model:value="libraryRules.autoMarkMissing" />
            </div>
          </div>
          <div class="mt-3">
            <div class="text-sm mb-1">不参与识别的范围</div>
            <NInput
              v-model:value="libraryRules.scopeText"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder="每行一个，例如：&#10;2026年/10月秋&#10;2019年"
            />
            <div class="text-xs text-gray-400 mt-1">
              只影响识别、恢复与缺失判断；这些目录仍会正常扫描、列出文件与播放。
            </div>
          </div>
        </section>

        <!-- 扫描 -->
        <section class="surface-inset rounded-control bg-gray-200/60 p-3 dark:bg-zinc-800">
          <div class="flex flex-wrap items-end gap-3">
            <div class="flex-1 min-w-[240px] space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">扫描节点</div>
              <NSelect
                v-model:value="libraryScanDriveIds"
                multiple
                clearable
                :options="libraryDriveOptions"
                :disabled="libraryScanning"
                placeholder="默认全部参与库同步的节点"
              />
            </div>
            <NButton
              type="primary"
              :loading="libraryScanning"
              :disabled="libraryScanning"
              @click="startLibraryScan"
            >
              {{ libraryScanning ? "扫描中..." : "开始扫描" }}
            </NButton>
          </div>
          <div class="mt-2 text-xs">
            <span v-if="libraryScanStatus.phase === 'idle'" class="text-gray-400">
              尚未扫描。扫描只读取文件系统并更新索引，不会改动番剧表。
            </span>
            <span v-else-if="libraryScanning" class="text-blue-600 dark:text-blue-400">
              正在扫描 {{ libraryScanStatus.driveIds.length }} 个节点（已完成 {{ libraryScanStatus.drives.length }}）...
            </span>
            <span
              v-else-if="libraryScanStatus.phase === 'done'"
              :class="libraryScanStatus.expired ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'"
            >
              {{
                libraryScanStatus.expired
                  ? "扫描结果已超过 1 小时，请重新扫描。"
                  : `扫描完成，用时 ${libraryScanDuration}。请核对结果并勾选要执行的条目。`
              }}
            </span>
            <span v-else class="text-red-600 dark:text-red-400">
              {{ libraryScanStatus.error ?? "扫描失败" }}
            </span>
          </div>
          <div v-if="libraryScanStatus.drives.length" class="mt-2 flex flex-wrap gap-2">
            <NTag
              v-for="drive in libraryScanStatus.drives"
              :key="drive.driveId"
              size="small"
              :type="drive.ok ? 'success' : 'error'"
              :bordered="false"
            >
              {{ drive.driveId }} · {{ drive.ok ? `${drive.rows} 条` : "失败" }}
            </NTag>
          </div>
        </section>

        <div
          v-if="libraryPreview && !libraryPreview.canApply"
          class="rounded-control border border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          <div class="font-medium mb-0.5">扫描健康检查未通过，暂不允许执行</div>
          <div>{{ libraryPreview.blockedReason ?? "请先完成一次成功的全量扫描" }}</div>
        </div>

        <div v-if="libraryPreview" class="max-h-[42vh] overflow-y-auto space-y-4 pr-1">
          <section>
            <div class="flex items-center justify-between mb-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                新增（已选 {{ selectedCounts.discovered }} / {{ libraryPreview.discovered.length }}）
              </div>
              <NButton size="tiny" quaternary @click="selectAll('discovered', true)">全选</NButton>
            </div>
            <div
              v-for="item in libraryPreview.discovered"
              :key="item.path"
              class="flex items-center gap-2 py-1 text-sm border-b border-gray-100 dark:border-gray-800 last:border-0"
            >
              <NCheckbox v-model:checked="librarySelection.discovered[item.path]" />
              <span class="flex-1 min-w-0 truncate text-gray-700 dark:text-gray-300">
                {{ item.year }} / {{ item.type }} / {{ item.name }}
              </span>
              <NTag size="small" type="success" :bordered="false">bgm{{ item.bgmid }}</NTag>
            </div>
            <div v-if="!libraryPreview.discovered.length" class="text-xs text-gray-400">无新增</div>
          </section>

          <section>
            <div class="flex items-center justify-between mb-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                恢复（已选 {{ selectedCounts.restorable }} / {{ libraryPreview.restorable.length }}）
              </div>
              <NButton size="tiny" quaternary @click="selectAll('restorable', true)">全选</NButton>
            </div>
            <div
              v-for="row in libraryPreview.restorable"
              :key="row.id"
              class="flex items-center gap-2 py-1 text-sm border-b border-gray-100 dark:border-gray-800 last:border-0"
            >
              <NCheckbox v-model:checked="librarySelection.restorable[row.id]" />
              <span class="flex-1 min-w-0 truncate text-gray-700 dark:text-gray-300">
                {{ row.year }} / {{ row.type }} / {{ row.name }}
              </span>
              <span class="text-xs text-gray-400 font-mono">laID {{ row.id }}</span>
            </div>
            <div v-if="!libraryPreview.restorable.length" class="text-xs text-gray-400">无待恢复</div>
          </section>

          <section v-if="libraryPreview.renamed.length">
            <div class="flex items-center justify-between mb-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                名称不一致（已选 {{ selectedCounts.renamed }} / {{ libraryPreview.renamed.length }}）
              </div>
              <NButton size="tiny" quaternary @click="selectAll('renamed', true)">全选</NButton>
            </div>
            <div class="text-xs text-gray-400 mb-1">
              同 bgmid 但目录名称/年份/分类变化；默认不勾选，确认后会把既有条目改名到目录名。
            </div>
            <div
              v-for="item in libraryPreview.renamed"
              :key="item.id"
              class="rounded-control surface-inset bg-gray-200/60 px-3 py-2 mb-1.5 dark:bg-zinc-800"
            >
              <div class="flex items-start gap-2">
                <NCheckbox v-model:checked="librarySelection.renamed[item.id]" />
                <div class="min-w-0 flex-1 text-sm">
                  <div class="text-gray-700 dark:text-gray-300 break-all">
                    <span class="text-gray-400">现有：</span>
                    {{ item.before.year }} / {{ item.before.type }} / {{ item.before.name }}
                  </div>
                  <div class="text-gray-800 dark:text-gray-200 break-all mt-0.5">
                    <span class="text-gray-400">目录：</span>
                    {{ item.after.year }} / {{ item.after.type }} / {{ item.after.name }}
                  </div>
                  <div class="text-xs text-gray-400 mt-0.5">
                    laID {{ item.id }} · bgm{{ item.after.bgmid }} · {{ item.reason }}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section>
            <div class="flex items-center justify-between mb-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                缺失（已选 {{ selectedCounts.missing }} / {{ libraryPreview.missing.length }}）
              </div>
              <NButton size="tiny" quaternary @click="selectAll('missing', true)">全选</NButton>
            </div>
            <div class="text-xs text-gray-400 mb-1">
              勾选后会把番剧标记为删除；只在相关分类被本次扫描节点完整覆盖时才会列出。
            </div>
            <div
              v-for="row in libraryPreview.missing"
              :key="row.id"
              class="flex items-center gap-2 py-1 text-sm border-b border-gray-100 dark:border-gray-800 last:border-0"
            >
              <NCheckbox v-model:checked="librarySelection.missing[row.id]" />
              <span class="flex-1 min-w-0 truncate text-gray-700 dark:text-gray-300">
                {{ row.year }} / {{ row.type }} / {{ row.name }}
              </span>
              <span class="text-xs text-gray-400 font-mono">laID {{ row.id }}</span>
            </div>
            <div v-if="!libraryPreview.missing.length" class="text-xs text-gray-400">无缺失</div>
          </section>

          <section v-if="libraryPreview.unmatched.length">
            <div class="text-sm font-medium text-gray-800 dark:text-gray-200 mb-1.5">
              无法识别（{{ libraryPreview.unmatched.length }}，仅供核对）
            </div>
            <div
              v-for="item in libraryPreview.unmatched"
              :key="item.path"
              class="py-1 text-sm border-b border-gray-100 dark:border-gray-800 last:border-0"
            >
              <div class="text-gray-700 dark:text-gray-300 truncate">{{ item.path }}</div>
              <div class="text-xs text-gray-400">
                {{ item.reason }}
                <span v-if="item.driveIds.length">· {{ item.driveIds.join(" / ") }}</span>
              </div>
            </div>
          </section>
        </div>

        <div
          v-else-if="!libraryLoading"
          class="py-8 text-center text-sm text-gray-400"
        >
          选择扫描节点后点击「开始扫描」，识别结果会显示在这里。
        </div>
      </div>

      <template #footer>
        <div class="flex w-full flex-wrap items-center justify-between gap-3">
          <div class="text-xs text-gray-400">
            执行只处理勾选条目；无法识别的目录不会写入。名称不一致默认不勾选，需人工确认。
          </div>
          <div class="flex gap-2">
            <NButton :disabled="libraryApplying" @click="libraryModal = false">关闭</NButton>
            <NButton
              type="primary"
              :loading="libraryApplying"
              :disabled="!canExecuteLibrarySync"
              @click="executeLibrarySync"
            >
              执行勾选（{{ totalSelected }}）
            </NButton>
          </div>
        </div>
      </template>
    </UniModal>

    <!-- 新建 / 编辑 drawer -->
    <NDrawer
      v-model:show="animeDrawer"
      :width="isMobile ? '100%' : 520"
      placement="right"
      :class="isMobile ? 'full-bleed-drawer' : ''"
    >
      <NDrawerContent
        :title="drawerMode === 'create' ? '新建番剧' : '编辑番剧'"
        closable
      >
        <div class="space-y-5">
          <section class="surface-inset rounded-control bg-gray-200/60 p-3 dark:bg-zinc-800">
            <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
              从目录名自动填充
            </div>
            <div class="mt-2 flex flex-wrap items-start gap-2">
              <NInput
                v-model:value="formDirectoryPath"
                placeholder="/2026年/7月夏/番剧名 123456"
                class="min-w-[220px] flex-1"
                @keyup.enter="fillFromDirectory"
              />
              <NButton secondary :loading="deriving" @click="fillFromDirectory">
                解析
              </NButton>
            </div>
            <div class="mt-1 text-xs text-gray-400">
              会填充 year / type / name / bgmid / title / nsfw，仍可手动修改。
            </div>
          </section>

          <div v-if="drawerMode === 'edit' && record" class="flex flex-wrap gap-4">
            <div>
              <div class="text-xs text-gray-400 mb-0.5">laID</div>
              <div class="text-base font-semibold text-gray-800 dark:text-gray-200">
                {{ record.id }}
              </div>
            </div>
            <div>
              <div class="text-xs text-gray-400 mb-0.5">source</div>
              <div class="text-base font-semibold text-gray-800 dark:text-gray-200">
                {{ record.episode_start_manual === 1 ? "manual" : "auto" }}
              </div>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                name
              </div>
              <NInput v-model:value="form.name" placeholder="番剧名称" />
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                bgmid
              </div>
              <NInput v-model:value="form.bgmid" placeholder="Bangumi ID（可空）" />
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                year
              </div>
              <NInput v-model:value="form.year" placeholder="如 2026年" />
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                type
              </div>
              <NInput v-model:value="form.type" placeholder="如 7月夏" />
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                title
              </div>
              <NInput
                v-model:value="form.title"
                placeholder="留空则自动从目录名派生"
              />
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                poster
              </div>
              <NInput v-model:value="form.poster" placeholder="封面 URL（可空）" />
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                nsfw
              </div>
              <NSwitch
                :value="form.nsfw === 1"
                @update:value="(v: boolean) => (form.nsfw = v ? 1 : 0)"
              />
            </div>
            <template v-if="drawerMode === 'edit'">
              <div class="space-y-1.5">
                <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                  deleted
                </div>
                <NSwitch
                  :value="form.deleted === 1"
                  @update:value="(v: boolean) => (form.deleted = v ? 1 : 0)"
                />
              </div>
              <div class="space-y-1.5">
                <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                  views
                </div>
                <NInputNumber
                  v-model:value="form.views"
                  :min="0"
                  placeholder="播放量"
                  class="!w-full"
                />
              </div>
            </template>
          </div>

          <NDivider class="!my-1" />

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-[140px_1fr] items-start">
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                手动指定集数起点
              </div>
              <div class="flex items-center gap-2">
                <NSwitch v-model:value="formManual" />
                <NTag
                  size="small"
                  :type="formManual ? 'warning' : 'info'"
                  :bordered="false"
                  >{{ formManual ? "manual" : "auto" }}</NTag
                >
              </div>
              <div class="text-xs text-gray-400">
                {{ formManual ? "识别同步不会改写" : "由 Bangumi 剧集自动回填" }}
              </div>
            </div>
            <div class="space-y-1.5">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                episode_start
              </div>
              <NInputNumber
                v-model:value="formEpisodeStart"
                :min="1"
                :disabled="!formManual"
                :placeholder="formManual ? '>=1' : 'auto'"
                class="!w-full"
              />
              <div v-if="drawerMode === 'edit' && record" class="text-xs text-gray-400">
                当前值：<span class="font-mono">{{ record.episode_start ?? "null" }}</span>
              </div>
            </div>
          </div>
        </div>

        <template #footer>
          <div class="flex justify-end gap-2">
            <NButton secondary @click="animeDrawer = false">关闭</NButton>
            <NButton type="primary" :loading="saving" @click="saveAll">
              {{ drawerMode === "create" ? "创建" : "保存全部" }}
            </NButton>
          </div>
        </template>
      </NDrawerContent>
    </NDrawer>

    <!-- 最近操作记录 -->
    <NDrawer
      v-model:show="auditDrawer"
      :width="isMobile ? '100%' : 520"
      placement="right"
      :class="isMobile ? 'full-bleed-drawer' : ''"
    >
      <NDrawerContent title="最近操作" closable>
        <div v-if="auditLoading" class="py-8 text-center text-sm text-gray-400">
          加载中...
        </div>
        <div v-else-if="!auditList.length" class="py-8 text-center text-sm text-gray-400">
          暂无操作记录
        </div>
        <div v-else class="space-y-3">
          <div
            v-for="item in auditList"
            :key="item.id"
            class="rounded-control surface-inset bg-gray-200/60 p-3 dark:bg-zinc-800"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
                {{ auditActionLabel(item.action) }}
              </div>
              <div class="text-xs text-gray-400">
                {{ formatAuditTime(item.created_at) }}
              </div>
            </div>
            <div class="mt-0.5 text-xs text-gray-400">
              {{ item.operator_name || (item.operator_id === 0 ? "系统" : `#${item.operator_id}`) }}
              · laID {{ item.target_id ?? "—" }}
            </div>
            <pre
              v-if="item.after_json"
              class="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-xs bg-white/60 p-2 text-[11px] leading-relaxed text-gray-500 dark:bg-zinc-900/40 dark:text-gray-400"
            >{{ formatAuditJson(item.after_json) }}</pre>
          </div>
        </div>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<script lang="ts" setup>
import { h, type VNode } from "vue";
import { Icon } from "@iconify/vue";
import type { DataTableColumns } from "naive-ui";
import { NButton, NPopconfirm } from "naive-ui";
import { useCloseWatcher } from "~/composables/useCloseWatcher";

definePageMeta({ layout: "admin" });
useHead({ title: "番剧编辑" });

interface AnimeListItem {
  id: number;
  year: string;
  type: string;
  name: string;
  views: number;
  bgmid: string | null;
  nsfw: number;
  title: string | null;
  deleted: number;
  poster: string | null;
  episode_start: number | null;
  episode_start_manual: 0 | 1;
}

interface LibraryDirectoryItem {
  path: string;
  year: string;
  type: string;
  name: string;
  bgmid: string;
  title: string;
  nsfw: number;
}

interface LibraryAnimeRow {
  id: number;
  year: string;
  type: string;
  name: string;
  bgmid: string | null;
  title: string | null;
  deleted: number;
}

interface LibraryRenamedItem {
  id: number;
  path: string;
  reason: string;
  before: LibraryAnimeRow;
  after: LibraryDirectoryItem;
}

interface LibrarySyncPreview {
  discovered: LibraryDirectoryItem[];
  restorable: LibraryAnimeRow[];
  missing: LibraryAnimeRow[];
  renamed: LibraryRenamedItem[];
  unmatched: { path: string; reason: string; driveIds: string[] }[];
  directoryCount: number;
  canMarkMissing: boolean;
  scanHealthy: boolean;
  blockedReason: string | null;
  canApply: boolean;
}

interface LibraryRules {
  autoAdd: boolean;
  autoRestore: boolean;
  autoMarkMissing: boolean;
  excludedScopes: string[];
}

interface LibraryScanDriveResult {
  driveId: string;
  ok: boolean;
  rows: number;
  error?: string;
}

interface LibraryScanStatus {
  jobId: string | null;
  running: boolean;
  phase: "idle" | "scanning" | "previewing" | "done" | "failed";
  startedAt: number | null;
  finishedAt: number | null;
  driveIds: string[];
  drives: LibraryScanDriveResult[];
  preview: LibrarySyncPreview | null;
  error: string | null;
  expired: boolean;
}

interface LibraryDriveOption {
  id: string;
  name: string;
  enabled: boolean;
  librarySync: boolean;
}

interface AdminAuditItem {
  id: number;
  operator_id: number;
  operator_name: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  before_json: string | null;
  after_json: string | null;
  created_at: string;
}

const searchValue = ref("");
const activeTab = ref<"library" | "recycle">("library");
const checkedRowKeys = ref<Array<string | number>>([]);
const batchRestoring = ref(false);
const list = ref<AnimeListItem[]>([]);
const listLoading = ref(false);
const isMobile = ref(false);

const pagination = reactive({
  page: 1,
  pageSize: 20,
  itemCount: 0,
  showSizePicker: true,
  pageSizes: [20, 50, 100],
});

const tableColumns = computed<DataTableColumns<AnimeListItem>>(() => {
  const columns: DataTableColumns<AnimeListItem> = [
  {
    title: "laID",
    key: "id",
    width: 80,
    render: (row) => h("span", { class: "font-mono" }, String(row.id)),
  },
  {
    title: "名称",
    key: "name",
    minWidth: 200,
    ellipsis: { tooltip: true },
    render: (row) =>
      h("div", { class: "flex items-center gap-1.5" }, [
        row.deleted === 1
          ? h(Icon, {
              icon: "fluent:delete-24-regular",
              width: 14,
              class: "text-gray-400",
            })
          : null,
        h(
          "span",
          {
            class:
              row.deleted === 1 ? "text-gray-400 line-through" : "font-medium",
          },
          row.name,
        ),
      ]),
  },
  {
    title: "year",
    key: "year",
    width: 90,
  },
  {
    title: "type",
    key: "type",
    width: 80,
  },
  {
    title: "bgmid",
    key: "bgmid",
    width: 100,
    render: (row) =>
      h("span", { class: "font-mono text-xs" }, row.bgmid ?? "—"),
  },
  {
    title: "views",
    key: "views",
    width: 80,
    render: (row) =>
      h("span", { class: "font-mono" }, row.views.toLocaleString()),
  },
  {
    title: "ep_start",
    key: "episode_start",
    width: 100,
    render: (row) =>
      h("span", { class: "font-mono text-xs" }, [
        row.episode_start ?? "—",
        row.episode_start_manual === 1
          ? h("span", { class: "text-amber-500 ml-1" }, "M")
          : null,
      ]),
  },
  {
    title: "操作",
    key: "actions",
    width: 150,
    fixed: "right",
    render: (row) => {
      const actionNodes: VNode[] = [
        h(
          NButton,
          {
            size: "small",
            secondary: true,
            onClick: () => openEdit(row.id),
          },
          { default: () => "编辑" },
        ),
      ];
      if (row.deleted === 1) {
        actionNodes.push(
          h(
            NButton,
            {
              size: "small",
              secondary: true,
              type: "primary",
              onClick: () => restoreAnime(row),
            },
            { default: () => "恢复" },
          ),
        );
      } else {
        actionNodes.push(
          h(
            NPopconfirm,
            { onPositiveClick: () => deleteAnime(row) },
            {
              trigger: () =>
                h(
                  NButton,
                  { size: "small", secondary: true, type: "error" },
                  { default: () => "删除" },
                ),
              default: () => `确认删除《${row.name}》？`,
            },
          ),
        );
      }
      return h("div", { class: "flex items-center gap-1" }, actionNodes);
    },
  },
  ];

  if (activeTab.value === "recycle") {
    columns.unshift({ type: "selection" });
  }
  return columns;
});

async function loadList() {
  listLoading.value = true;
  try {
    const params: Record<string, unknown> = {
      page: pagination.page,
      pageSize: pagination.pageSize,
    };
    if (searchValue.value.trim()) params.search = searchValue.value.trim();
    params.deleted = activeTab.value === "recycle" ? 1 : 0;
    const result = await api.get("/v2/admin/anime/list", { params });
    if (result.data?.code === 200) {
      const data = result.data.data as { list: AnimeListItem[]; total: number };
      list.value = data.list;
      pagination.itemCount = data.total;
    }
  } catch (_e) {
    window.$message?.error("获取列表失败");
  } finally {
    listLoading.value = false;
  }
}

function onSearch() {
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

function onTabChange(value: string) {
  activeTab.value = value === "recycle" ? "recycle" : "library";
  pagination.page = 1;
  checkedRowKeys.value = [];
  loadList();
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { data?: { message?: unknown } } }).response;
    const message = response?.data?.message;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

async function deleteAnime(row: AnimeListItem) {
  try {
    await api.post("/v2/admin/anime/delete", { laID: row.id });
    window.$message?.success("已移入回收站");
    checkedRowKeys.value = [];
    await loadList();
  } catch (error: unknown) {
    window.$message?.error(getApiErrorMessage(error, "删除失败"));
  }
}

async function restoreAnime(row: AnimeListItem) {
  try {
    await api.post("/v2/admin/anime/restore", { laID: row.id });
    window.$message?.success("已恢复");
    checkedRowKeys.value = [];
    await loadList();
  } catch (error: unknown) {
    window.$message?.error(getApiErrorMessage(error, "恢复失败"));
  }
}

async function batchRestore() {
  if (checkedRowKeys.value.length === 0) return;
  batchRestoring.value = true;
  try {
    const laIDs = checkedRowKeys.value.map((id) => Number(id));
    const result = await api.post("/v2/admin/anime/batch-restore", { laIDs });
    if (result.data?.code === 200) {
      window.$message?.success(result.data?.message ?? "批量恢复完成");
    }
    checkedRowKeys.value = [];
    await loadList();
  } catch (error: unknown) {
    window.$message?.error(getApiErrorMessage(error, "批量恢复失败"));
  } finally {
    batchRestoring.value = false;
  }
}

// ---- 最近操作 ----
const auditDrawer = ref(false);
const auditLoading = ref(false);
const auditList = ref<AdminAuditItem[]>([]);

useCloseWatcher(
  () => auditDrawer.value,
  () => {
    auditDrawer.value = false;
  },
);

const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: "新建番剧",
  update: "编辑番剧",
  delete: "删除番剧",
  restore: "恢复番剧",
  batch_restore: "批量恢复",
  episode_start: "集数起点",
  library_sync: "识别入库",
  library_rename: "识别改名",
};

function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

function formatAuditTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function formatAuditJson(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

async function openAudit() {
  auditDrawer.value = true;
  auditLoading.value = true;
  try {
    const result = await api.get("/v2/admin/audit/list", {
      params: { targetType: "anime", page: 1, pageSize: 50 },
    });
    if (result.data?.code === 200) {
      auditList.value = result.data.data?.list ?? [];
    }
  } catch (_error) {
    auditList.value = [];
  } finally {
    auditLoading.value = false;
  }
}

// ---- 识别入库 ----
const libraryModal = ref(false);
const libraryLoading = ref(false);
const libraryApplying = ref(false);
const libraryRulesSaving = ref(false);

const libraryRules = reactive({
  autoAdd: true,
  autoRestore: true,
  autoMarkMissing: false,
  scopeText: "",
});

const libraryDrives = ref<LibraryDriveOption[]>([]);
const libraryScanDriveIds = ref<string[] | null>([]);
const libraryScanStatus = ref<LibraryScanStatus>({
  jobId: null,
  running: false,
  phase: "idle",
  startedAt: null,
  finishedAt: null,
  driveIds: [],
  drives: [],
  preview: null,
  error: null,
  expired: false,
});
const librarySelection = reactive({
  discovered: {} as Record<string, boolean>,
  restorable: {} as Record<string, boolean>,
  missing: {} as Record<string, boolean>,
  renamed: {} as Record<string, boolean>,
});
const librarySelectionJobId = ref<string | null>(null);

const libraryPreview = computed(() => libraryScanStatus.value.preview);
const libraryScanning = computed(() => libraryScanStatus.value.running);
const libraryDriveOptions = computed(() =>
  libraryDrives.value.map((drive) => ({
    label: `${drive.name}（${drive.id}）`,
    value: drive.id,
  })),
);
const libraryScanDuration = computed(() => {
  const { startedAt, finishedAt } = libraryScanStatus.value;
  if (!startedAt || !finishedAt) return "";
  return `${Math.max(1, Math.round((finishedAt - startedAt) / 1000))} 秒`;
});
const selectedCounts = computed(() => {
  const preview = libraryPreview.value;
  return {
    discovered:
      preview?.discovered.filter(
        (item) => librarySelection.discovered[item.path],
      ).length ?? 0,
    restorable:
      preview?.restorable.filter((row) => librarySelection.restorable[row.id])
        .length ?? 0,
    missing:
      preview?.missing.filter((row) => librarySelection.missing[row.id])
        .length ?? 0,
    renamed:
      preview?.renamed.filter((row) => librarySelection.renamed[row.id])
        .length ?? 0,
  };
});
const totalSelected = computed(
  () =>
    selectedCounts.value.discovered +
    selectedCounts.value.restorable +
    selectedCounts.value.missing +
    selectedCounts.value.renamed,
);
const canExecuteLibrarySync = computed(
  () =>
    !!libraryPreview.value?.canApply &&
    !libraryScanning.value &&
    !libraryApplying.value &&
    !libraryScanStatus.value.expired &&
    totalSelected.value > 0,
);

let libraryPollTimer: ReturnType<typeof setInterval> | null = null;

function stopLibraryPolling() {
  if (libraryPollTimer) {
    clearInterval(libraryPollTimer);
    libraryPollTimer = null;
  }
}

function initLibrarySelection(preview: LibrarySyncPreview) {
  for (const key of Object.keys(librarySelection.discovered)) {
    delete librarySelection.discovered[key];
  }
  for (const key of Object.keys(librarySelection.restorable)) {
    delete librarySelection.restorable[key];
  }
  for (const key of Object.keys(librarySelection.missing)) {
    delete librarySelection.missing[key];
  }
  for (const key of Object.keys(librarySelection.renamed)) {
    delete librarySelection.renamed[key];
  }
  for (const item of preview.discovered) {
    librarySelection.discovered[item.path] = true;
  }
  for (const row of preview.restorable) {
    librarySelection.restorable[row.id] = true;
  }
  for (const row of preview.missing) {
    librarySelection.missing[row.id] = true;
  }
  // 名称不一致默认不勾选，必须人工确认。
  for (const row of preview.renamed) {
    librarySelection.renamed[row.id] = false;
  }
}

function selectAll(
  kind: "discovered" | "restorable" | "missing" | "renamed",
  checked: boolean,
) {
  const preview = libraryPreview.value;
  if (!preview) return;
  if (kind === "discovered") {
    for (const item of preview.discovered) {
      librarySelection.discovered[item.path] = checked;
    }
  } else if (kind === "restorable") {
    for (const row of preview.restorable) {
      librarySelection.restorable[row.id] = checked;
    }
  } else if (kind === "missing") {
    for (const row of preview.missing) {
      librarySelection.missing[row.id] = checked;
    }
  } else {
    for (const row of preview.renamed) {
      librarySelection.renamed[row.id] = checked;
    }
  }
}

function applyLibraryScanStatus(status: LibraryScanStatus) {
  libraryScanStatus.value = status;
  if (
    status.preview &&
    status.jobId &&
    status.jobId !== librarySelectionJobId.value
  ) {
    librarySelectionJobId.value = status.jobId;
    initLibrarySelection(status.preview);
  }
}

function startLibraryPolling() {
  stopLibraryPolling();
  libraryPollTimer = setInterval(pollLibraryScanStatus, 2000);
}

async function pollLibraryScanStatus() {
  try {
    const result = await api.get("/v2/admin/anime/library/scan/status", {
      noCatch: true,
    });
    if (result.data?.code !== 200) return;
    const status = result.data.data as LibraryScanStatus;
    applyLibraryScanStatus(status);
    if (!status.running) stopLibraryPolling();
  } catch (_error) {
    // 轮询失败时保持当前状态，下一次继续
  }
}

async function loadLibraryRules() {
  try {
    const result = await api.get("/v2/admin/anime/library/rules");
    if (result.data?.code !== 200) return;
    const rules = result.data.data as LibraryRules;
    libraryRules.autoAdd = rules.autoAdd;
    libraryRules.autoRestore = rules.autoRestore;
    libraryRules.autoMarkMissing = rules.autoMarkMissing;
    libraryRules.scopeText = rules.excludedScopes.join("\n");
  } catch (_error) {
    // 拦截器已提示
  }
}

async function saveLibraryRules() {
  libraryRulesSaving.value = true;
  try {
    const excludedScopes = libraryRules.scopeText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const result = await api.post("/v2/admin/anime/library/rules", {
      autoAdd: libraryRules.autoAdd,
      autoRestore: libraryRules.autoRestore,
      autoMarkMissing: libraryRules.autoMarkMissing,
      excludedScopes,
    });
    if (result.data?.code === 200) {
      const rules = result.data.data as LibraryRules;
      libraryRules.scopeText = rules.excludedScopes.join("\n");
      window.$message?.success("规则已保存，下次扫描生效");
    }
  } catch (_error) {
    // 拦截器已提示
  } finally {
    libraryRulesSaving.value = false;
  }
}

async function loadLibraryDrives() {
  try {
    const result = await api.get("/v2/admin/drive/all");
    if (result.data?.code !== 200) return;
    const drives = result.data.data as LibraryDriveOption[];
    libraryDrives.value = drives.filter(
      (drive) => drive.enabled && drive.librarySync,
    );
  } catch (_error) {
    // 拦截器已提示
  }
}

async function openLibrarySync() {
  libraryModal.value = true;
  libraryLoading.value = true;
  try {
    await Promise.all([
      loadLibraryRules(),
      loadLibraryDrives(),
      pollLibraryScanStatus(),
    ]);
    if (libraryScanning.value) startLibraryPolling();
  } finally {
    libraryLoading.value = false;
  }
}

async function startLibraryScan() {
  try {
    const result = await api.post("/v2/admin/anime/library/scan", {
      driveIds:
        (libraryScanDriveIds.value?.length ?? 0) > 0
          ? libraryScanDriveIds.value
          : undefined,
    });
    if (result.data?.code !== 200) return;
    librarySelectionJobId.value = null;
    libraryScanStatus.value = {
      jobId: result.data.data?.jobId ?? null,
      running: true,
      phase: "scanning",
      startedAt: Date.now(),
      finishedAt: null,
      driveIds:
        (libraryScanDriveIds.value?.length ?? 0) > 0
          ? [...libraryScanDriveIds.value!]
          : libraryDrives.value.map((drive) => drive.id),
      drives: [],
      preview: null,
      error: null,
      expired: false,
    };
    window.$message?.success("扫描已开始");
    startLibraryPolling();
    await pollLibraryScanStatus();
  } catch (_error) {
    // 拦截器已提示
  }
}

async function executeLibrarySync() {
  const preview = libraryPreview.value;
  const jobId = libraryScanStatus.value.jobId;
  if (!preview || !jobId) return;

  libraryApplying.value = true;
  try {
    const selection = {
      discovered: preview.discovered
        .filter((item) => librarySelection.discovered[item.path])
        .map((item) => item.path),
      restorable: preview.restorable
        .filter((row) => librarySelection.restorable[row.id])
        .map((row) => row.id),
      missing: preview.missing
        .filter((row) => librarySelection.missing[row.id])
        .map((row) => row.id),
      renamed: preview.renamed
        .filter((row) => librarySelection.renamed[row.id])
        .map((row) => row.id),
    };
    const result = await api.post("/v2/admin/anime/library/sync", {
      jobId,
      selection,
    });
    if (result.data?.code === 200) {
      window.$message?.success(result.data?.message ?? "执行完成");
      libraryModal.value = false;
      librarySelectionJobId.value = null;
      stopLibraryPolling();
      pagination.page = 1;
      await loadList();
    }
  } catch (_error) {
    // 拦截器已提示
  } finally {
    libraryApplying.value = false;
  }
}

watch(libraryModal, (visible) => {
  if (!visible) stopLibraryPolling();
});

onBeforeUnmount(() => {
  stopLibraryPolling();
  window.removeEventListener("resize", updateIsMobile);
});

// ---- 新建 / 编辑 drawer ----
const animeDrawer = ref(false);
const drawerMode = ref<"create" | "edit">("edit");
const record = ref<AnimeListItem | null>(null);
const saving = ref(false);
const deriving = ref(false);
const formDirectoryPath = ref("");

useCloseWatcher(
  () => animeDrawer.value,
  () => {
    animeDrawer.value = false;
  },
);

const form = reactive({
  name: "",
  year: "",
  type: "",
  bgmid: "" as string | null,
  title: "" as string | null,
  poster: "" as string | null,
  nsfw: 0 as 0 | 1,
  deleted: 0 as 0 | 1,
  views: 0 as number | null,
});
const formManual = ref(false);
const formEpisodeStart = ref<number | null>(null);

function resetForm() {
  form.name = "";
  form.year = "";
  form.type = "";
  form.bgmid = null;
  form.title = null;
  form.poster = null;
  form.nsfw = 0;
  form.deleted = 0;
  form.views = 0;
  formManual.value = false;
  formEpisodeStart.value = null;
  formDirectoryPath.value = "";
}

function fillForm(r: AnimeListItem) {
  form.name = r.name;
  form.year = r.year;
  form.type = r.type;
  form.bgmid = r.bgmid;
  form.title = r.title;
  form.poster = r.poster;
  form.nsfw = r.nsfw as 0 | 1;
  form.deleted = r.deleted as 0 | 1;
  form.views = r.views;
  formManual.value = r.episode_start_manual === 1;
  formEpisodeStart.value = r.episode_start;
  formDirectoryPath.value = `${r.year}/${r.type}/${r.name}`;
}

function openCreate() {
  record.value = null;
  drawerMode.value = "create";
  resetForm();
  animeDrawer.value = true;
}

async function openEdit(laID: number) {
  try {
    const result = await api.get("/v2/admin/anime", { params: { laID } });
    if (result.data?.code === 200) {
      record.value = result.data.data as AnimeListItem;
      drawerMode.value = "edit";
      fillForm(record.value);
      animeDrawer.value = true;
    }
  } catch (error: unknown) {
    window.$message?.error(getApiErrorMessage(error, "加载失败"));
  }
}

async function fillFromDirectory() {
  const path = formDirectoryPath.value.trim();
  if (!path) {
    window.$message?.warning("请先填写目录路径");
    return;
  }
  deriving.value = true;
  try {
    const result = await api.post("/v2/admin/anime/derive", { path });
    if (result.data?.code === 200) {
      const data = result.data.data as LibraryDirectoryItem;
      form.year = data.year;
      form.type = data.type;
      form.name = data.name;
      form.bgmid = data.bgmid;
      form.title = data.title;
      form.nsfw = data.nsfw === 1 ? 1 : 0;
      window.$message?.success("已从目录名填充");
    }
  } catch (error: unknown) {
    window.$message?.error(getApiErrorMessage(error, "解析失败"));
  } finally {
    deriving.value = false;
  }
}

async function saveAll() {
  if (
    formManual.value &&
    (!formEpisodeStart.value || formEpisodeStart.value < 1)
  ) {
    window.$message?.error("manual 模式下 episode_start 必须 >= 1");
    return;
  }
  if (!form.name.trim() || !form.year.trim() || !form.type.trim()) {
    window.$message?.error("year / type / name 不能为空");
    return;
  }

  saving.value = true;
  try {
    if (drawerMode.value === "create") {
      const payload: Record<string, unknown> = {
        year: form.year.trim(),
        type: form.type.trim(),
        name: form.name.trim(),
        bgmid: form.bgmid?.trim() || null,
        title: form.title?.trim() || null,
        nsfw: form.nsfw,
        poster: form.poster?.trim() || null,
      };
      if (formManual.value) payload.episode_start = formEpisodeStart.value;

      const result = await api.post("/v2/admin/anime/create", payload);
      const data = result.data?.data as { created: boolean; row: AnimeListItem };
      if (data?.created) {
        window.$message?.success("创建成功");
        animeDrawer.value = false;
        pagination.page = 1;
        await loadList();
      } else {
        window.$message?.info("番剧已存在，已为你打开该条目编辑");
        record.value = data.row;
        fillForm(data.row);
        drawerMode.value = "edit";
        await loadList();
      }
      return;
    }

    if (!record.value) return;
    await api.post("/v2/admin/anime/update", {
      laID: record.value.id,
      name: form.name,
      year: form.year,
      type: form.type,
      bgmid: form.bgmid,
      title: form.title,
      poster: form.poster,
      nsfw: form.nsfw,
      deleted: form.deleted,
      views: form.views,
    });
    const oldManual = record.value.episode_start_manual === 1;
    if (
      formManual.value !== oldManual ||
      (formManual.value &&
        formEpisodeStart.value !== record.value.episode_start)
    ) {
      const payload: Record<string, unknown> = {
        laID: record.value.id,
        manual: formManual.value,
      };
      if (formManual.value) payload.episode_start = formEpisodeStart.value;
      await api.post("/v2/admin/anime/episode-start", payload);
    }
    window.$message?.success("已保存");
    animeDrawer.value = false;
    await loadList();
  } catch (error: unknown) {
    window.$message?.error(getApiErrorMessage(error, "保存失败"));
  } finally {
    saving.value = false;
  }
}

function updateIsMobile() {
  isMobile.value = typeof window !== "undefined" && window.innerWidth < 768;
}

onMounted(() => {
  updateIsMobile();
  window.addEventListener("resize", updateIsMobile);
  loadList();
});

</script>

<style scoped></style>
