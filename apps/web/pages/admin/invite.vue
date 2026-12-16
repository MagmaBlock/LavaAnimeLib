<template>
  <div class="min-w-0">
    <div class="mb-6 px-3">
      <div class="text-sm text-gray-500 dark:text-gray-400">用户管理</div>
      <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">邀请码管理</h1>
    </div>

    <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
    <!-- 用户邀请规则配置 -->
    <div class="min-w-0 xl:col-span-2">
    <NCard :bordered="false" class="!rounded-xl">
      <template #header>
        <div class="flex items-center gap-2">
          <span class="text-base font-medium">用户邀请规则配置</span>
          <NTag size="small" :bordered="false">
            {{ policyForm.enabled ? "已开启" : "已关闭" }}
          </NTag>
        </div>
      </template>
      <template #header-extra>
        <NButton
          size="small"
          secondary
          type="primary"
          :loading="policySaving"
          @click="savePolicy"
        >
          <template #icon>
            <Icon
              icon="fluent:save-24-regular"
              width="15"
              height="15"
            />
          </template>
          保存规则
        </NButton>
      </template>

      <NSpin :show="policyLoading">
        <div class="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
          <NForm label-placement="top" size="small">
            <NFormItem label="用户自助邀请总开关">
              <div class="flex items-center gap-2">
                <NSwitch v-model:value="policyForm.enabled" />
                <span class="text-xs text-gray-400">
                  {{ policyForm.enabled ? "普通用户可按规则生成" : "关闭后仅管理员可签发" }}
                </span>
              </div>
            </NFormItem>
          </NForm>
          <NForm label-placement="top" size="small">
            <NFormItem label="要求已验证邮箱">
              <div class="flex items-center gap-2">
                <NSwitch v-model:value="policyForm.requireVerifiedEmail" />
                <span class="text-xs text-gray-400">
                  {{ policyForm.requireVerifiedEmail ? "需完成邮箱验证" : "不要求邮箱验证" }}
                </span>
              </div>
            </NFormItem>
          </NForm>
          <NForm label-placement="top" size="small">
            <NFormItem label="最少注册天数">
              <NInputNumber
                v-model:value="policyForm.minRegisterDays"
                :min="0"
                :max="3650"
                :show-button="false"
                class="!w-full"
              >
                <template #suffix>天</template>
              </NInputNumber>
            </NFormItem>
          </NForm>
          <NForm label-placement="top" size="small">
            <NFormItem label="每自然月额度（北京时间）">
              <NInputNumber
                v-model:value="policyForm.monthlyQuota"
                :min="0"
                :max="99"
                :show-button="false"
                class="!w-full"
              >
                <template #suffix>个</template>
              </NInputNumber>
            </NFormItem>
          </NForm>
          <NForm label-placement="top" size="small">
            <NFormItem label="默认有效期">
              <div class="flex w-full flex-wrap items-center gap-2">
                <NSwitch v-model:value="policyForm.defaultNeverExpire" />
                <span class="text-xs text-gray-400">默认无期限</span>
                <NInputNumber
                  v-if="!policyForm.defaultNeverExpire"
                  v-model:value="policyForm.defaultExpireDays"
                  :min="1"
                  :max="3650"
                  :show-button="false"
                  class="!w-24"
                >
                  <template #suffix>天</template>
                </NInputNumber>
              </div>
            </NFormItem>
          </NForm>
          <NForm label-placement="top" size="small">
            <NFormItem label="允许用户选择「无期限」">
              <div class="flex items-center gap-2">
                <NSwitch v-model:value="policyForm.allowNeverExpire" />
                <span class="text-xs text-gray-400">
                  {{ policyForm.allowNeverExpire ? "可选无期限" : "必须设置有效期" }}
                </span>
              </div>
            </NFormItem>
          </NForm>
          <NForm label-placement="top" size="small">
            <NFormItem label="最大有效期上限">
              <div class="flex flex-wrap items-center gap-2">
                <NSwitch v-model:value="policyForm.limitMaxExpire" />
                <span class="text-xs text-gray-400">限制最大天数</span>
                <NInputNumber
                  v-if="policyForm.limitMaxExpire"
                  v-model:value="policyForm.maxExpireDays"
                  :min="1"
                  :max="3650"
                  :show-button="false"
                  class="!w-24"
                >
                  <template #suffix>天</template>
                </NInputNumber>
              </div>
            </NFormItem>
          </NForm>
        </div>
        <p class="mt-1 text-xs leading-relaxed text-gray-400">
          白名单用户（用户管理里开启「邀请权限」）可豁免邮箱验证与注册天数限制，并可单独设置单人月度额度；管理员后台批量签发不受以上规则限制。
        </p>
      </NSpin>
    </NCard>
    </div>

      <!-- 管理员签发 -->
      <div class="min-w-0 xl:col-span-1">
        <NCard title="管理员签发系统邀请码" :bordered="false" class="!rounded-xl">
          <NForm label-placement="top">
            <NFormItem label="生成数量" required>
              <NInputNumber
                v-model:value="amount"
                :min="1"
                :max="100"
                class="!w-full"
              />
            </NFormItem>
            <NFormItem label="开启到期时间">
              <NSwitch v-model:value="timeLimit" />
            </NFormItem>
            <NFormItem v-if="timeLimit" label="快速设定几天后失效">
              <NInputNumber v-model:value="lateDays" :min="1" class="!w-full" />
            </NFormItem>
            <NFormItem v-if="timeLimit" label="失效时间">
              <NDatePicker
                v-model:value="expirationTime"
                type="datetime"
                class="!w-full"
              />
            </NFormItem>
            <NButton
              block
              secondary
              type="primary"
              :loading="generating"
              @click="send"
            >
              {{ timeLimit ? "生成限时系统邀请码" : "生成永久系统邀请码" }}
            </NButton>
          </NForm>
        </NCard>
      </div>

    </div>

    <!-- 邀请码列表 -->
    <div class="mt-4 min-w-0">
        <NCard
          :title="`邀请码列表（${total}${checkedRowKeys.length > 0 ? `，已选 ${checkedRowKeys.length}` : ''}）`"
          :bordered="false"
          class="!rounded-xl"
        >
          <template #header-extra>
            <NSpace size="small" :wrap="true">
              <NButton
                v-if="checkedRowKeys.length > 0"
                size="small"
                secondary
                @click="copySelected"
              >
                <template #icon>
                  <Icon
                    icon="fluent:clipboard-multiple-24-regular"
                    width="15"
                    height="15"
                  />
                </template>
                复制选中
              </NButton>
              <NPopconfirm
                v-if="checkedRowKeys.length > 0"
                @positive-click="batchRevoke"
              >
                <template #trigger>
                  <NButton size="small" type="error" secondary :loading="revoking">
                    <template #icon>
                      <Icon icon="fluent:prohibited-24-regular" width="15" height="15" />
                    </template>
                    撤销选中
                  </NButton>
                </template>
                确定撤销选中的 {{ checkedRowKeys.length }} 个邀请码？已使用或已撤销的会被跳过。
              </NPopconfirm>
              <NButton
                size="small"
                secondary
                :loading="loading"
                @click="fetchCodes"
              >
                <template #icon>
                  <Icon
                    icon="fluent:arrow-sync-24-regular"
                    width="15"
                    height="15"
                  />
                </template>
              </NButton>
            </NSpace>
          </template>

          <div class="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <NSelect
              v-model:value="statusFilter"
              :options="statusOptions"
              class="w-full sm:!w-32"
              size="small"
            />
            <NSelect
              v-model:value="sourceFilter"
              :options="sourceOptions"
              class="w-full sm:!w-32"
              size="small"
            />
            <div class="flex min-w-0 flex-1 items-center gap-2">
              <NInput
                v-model:value="keyword"
                size="small"
                clearable
                placeholder="搜索邀请码 / 创建者 / 使用者"
                @keyup.enter="applyFilters"
                @clear="applyFilters"
              />
              <NButton size="small" secondary @click="applyFilters">
                搜索
              </NButton>
            </div>
          </div>

          <NSpin :show="loading">
            <NEmpty
              v-if="!loading && codes.length === 0"
              description="暂无符合条件的邀请码"
            />
            <NDataTable
              v-else
              :columns="columns"
              :data="codes"
              :row-key="rowKey"
              :checked-row-keys="checkedRowKeys"
              :single-line="false"
              size="small"
              :scroll-x="968"
              @update:checked-row-keys="handleCheck"
            />
          </NSpin>

          <div v-if="total > 0" class="mt-4 flex justify-end">
            <NPagination
              v-model:page="page"
              :page-size="pageSize"
              :item-count="total"
              :page-sizes="[10, 20, 50]"
              show-size-picker
              @update:page="fetchCodes"
              @update:page-size="handlePageSizeChange"
            >
              <template #prefix> 共 {{ total }} 条 </template>
            </NPagination>
          </div>
        </NCard>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { useClipboard } from "@vueuse/core";
import { h, reactive } from "vue";
import dayjs from "dayjs";
import {
  NSpace,
  NButton,
  NPopconfirm,
  NTag,
  type DataTableColumns,
} from "naive-ui";
import type {
  AdminInviteCodeItem,
  InviteCodeStatus,
  InvitePolicySettings,
} from "@lavaanime/shared";

definePageMeta({
  layout: "admin",
});

useHead({ title: "邀请码管理" });

const message = useMessage();
const { copy } = useClipboard();

interface PolicyForm {
  enabled: boolean;
  requireVerifiedEmail: boolean;
  minRegisterDays: number | null;
  monthlyQuota: number | null;
  defaultNeverExpire: boolean;
  defaultExpireDays: number | null;
  allowNeverExpire: boolean;
  limitMaxExpire: boolean;
  maxExpireDays: number | null;
}

const policyLoading = ref(true);
const policySaving = ref(false);
const policyForm = reactive<PolicyForm>({
  enabled: true,
  requireVerifiedEmail: true,
  minRegisterDays: 30,
  monthlyQuota: 2,
  defaultNeverExpire: false,
  defaultExpireDays: 7,
  allowNeverExpire: true,
  limitMaxExpire: false,
  maxExpireDays: 30,
});

const amount = ref(1);
const timeLimit = ref(false);
const lateDays = ref(3);
const expirationTime = ref<number | null>(null);
const generating = ref(false);

const codes = ref<AdminInviteCodeItem[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);
const loading = ref(true);
const checkedRowKeys = ref<string[]>([]);
const statusFilter = ref<"all" | InviteCodeStatus>("all");
const sourceFilter = ref<"all" | "admin" | "user">("all");
const keyword = ref("");
const appliedKeyword = ref("");
const revoking = ref(false);
const revokingCode = ref<string | null>(null);

const statusOptions = [
  { label: "全部状态", value: "all" },
  { label: "有效", value: "valid" },
  { label: "已使用", value: "used" },
  { label: "已过期", value: "expired" },
  { label: "已撤销", value: "revoked" },
];

const sourceOptions = [
  { label: "全部来源", value: "all" },
  { label: "系统签发", value: "admin" },
  { label: "用户自助", value: "user" },
];

const statusMeta: Record<
  InviteCodeStatus,
  { label: string; type: "success" | "info" | "warning" | "error" }
> = {
  valid: { label: "有效", type: "success" },
  used: { label: "已使用", type: "info" },
  expired: { label: "已过期", type: "warning" },
  revoked: { label: "已撤销", type: "error" },
};

function formatTime(value: string | null) {
  return value ? dayjs(value).format("YYYY-MM-DD HH:mm") : "—";
}

function renderTrace(user: AdminInviteCodeItem["creator"]) {
  if (!user) return h("span", { class: "text-gray-400" }, "—");
  return h("div", { class: "min-w-0 leading-snug" }, [
    h(
      "div",
      { class: "truncate text-xs text-gray-700 dark:text-zinc-200" },
      `${user.name} #${user.id}`,
    ),
    h(
      "div",
      {
        class: "truncate text-[11px] text-gray-400",
        title: user.email,
      },
      user.email,
    ),
  ]);
}

function renderTimes(row: AdminInviteCodeItem) {
  return h("div", { class: "space-y-0.5 text-[11px] leading-snug" }, [
    h(
      "div",
      { class: "text-gray-600 dark:text-zinc-300", title: formatTime(row.createTime) },
      `创建 ${row.createTime ? dayjs(row.createTime).format("MM-DD HH:mm") : "—"}`,
    ),
    h(
      "div",
      { class: "text-gray-400", title: formatTime(row.useTime) },
      `使用 ${row.useTime ? dayjs(row.useTime).format("MM-DD HH:mm") : "—"}`,
    ),
  ]);
}

function renderExpiry(row: AdminInviteCodeItem) {
  if (row.revokedAt) {
    return h("div", { class: "space-y-0.5 text-[11px] leading-snug" }, [
      h(
        "div",
        { class: "text-red-500" },
        `撤销 ${dayjs(row.revokedAt).format("MM-DD HH:mm")}`,
      ),
      h(
        "div",
        {
          class: "truncate text-gray-400",
          title: row.revokedBy?.email ?? "",
        },
        row.revokedBy ? `操作人 ${row.revokedBy.name} #${row.revokedBy.id}` : "—",
      ),
    ]);
  }
  return h(
    "span",
    { class: row.expirationTime ? "text-xs" : "text-xs text-gray-400" },
    row.expirationTime ? formatTime(row.expirationTime) : "永久有效",
  );
}

function rowKey(row: AdminInviteCodeItem) {
  return row.code;
}

function handleCheck(keys: (string | number)[]) {
  checkedRowKeys.value = keys as string[];
}

const columns: DataTableColumns<AdminInviteCodeItem> = [
  { type: "selection", width: 32 },
  {
    title: "邀请码",
    key: "code",
    width: 136,
    render(row) {
      return h(
        "span",
        {
          class:
            "break-all font-mono text-xs font-semibold tracking-wide text-gray-800 dark:text-zinc-100",
        },
        row.code,
      );
    },
  },
  {
    title: "来源",
    key: "source",
    width: 76,
    render(row) {
      return h(
        NTag,
        {
          size: "small",
          bordered: false,
          type: row.source === "user" ? "info" : "default",
        },
        () => (row.source === "user" ? "用户自助" : "系统签发"),
      );
    },
  },
  {
    title: "状态",
    key: "status",
    width: 72,
    render(row) {
      const meta = statusMeta[row.status];
      return h(
        NTag,
        { size: "small", bordered: false, type: meta.type },
        () => meta.label,
      );
    },
  },
  {
    title: "创建者",
    key: "creator",
    width: 142,
    render(row) {
      return renderTrace(row.creator);
    },
  },
  {
    title: "使用者",
    key: "usedBy",
    width: 142,
    render(row) {
      return renderTrace(row.usedBy);
    },
  },
  {
    title: "创建 / 使用时间",
    key: "times",
    width: 112,
    render(row) {
      return renderTimes(row);
    },
  },
  {
    title: "有效期 / 撤销",
    key: "expiry",
    width: 124,
    render(row) {
      return renderExpiry(row);
    },
  },
  {
    title: "操作",
    key: "actions",
    width: 132,
    fixed: "right",
    render(row) {
      const buttons: ReturnType<typeof h>[] = [
        h(
          NButton,
          {
            size: "tiny",
            secondary: true,
            onClick: () => copyCode(row.code),
          },
          () => "复制",
        ),
      ];
      if (row.status === "valid") {
        buttons.push(
          h(
            NButton,
            {
              size: "tiny",
              secondary: true,
              onClick: () => copyLink(row.code),
            },
            () => "链接",
          ),
        );
      }
      if (row.status === "valid" || row.status === "expired") {
        buttons.push(
          h(
            NPopconfirm,
            {
              onPositiveClick: () => revokeOne(row.code),
            },
            {
              trigger: () =>
                h(
                  NButton,
                  {
                    size: "tiny",
                    type: "error",
                    secondary: true,
                    loading: revokingCode.value === row.code,
                  },
                  () => "撤销",
                ),
              default: () => "确定撤销该邀请码？",
            },
          ),
        );
      }
      return h(NSpace, { size: "small" }, () => buttons);
    },
  },
];

function applyPolicy(policy: InvitePolicySettings) {
  policyForm.enabled = policy.enabled;
  policyForm.requireVerifiedEmail = policy.requireVerifiedEmail;
  policyForm.minRegisterDays = policy.minRegisterDays;
  policyForm.monthlyQuota = policy.monthlyQuota;
  policyForm.defaultNeverExpire = policy.defaultExpireDays === null;
  policyForm.defaultExpireDays = policy.defaultExpireDays ?? 7;
  policyForm.allowNeverExpire = policy.allowNeverExpire;
  policyForm.limitMaxExpire = policy.maxExpireDays !== null;
  policyForm.maxExpireDays = policy.maxExpireDays ?? 30;
}

async function loadPolicy() {
  policyLoading.value = true;
  try {
    const result = await api.get("/v2/admin/invite/settings");
    if (result.data?.code === 200) {
      applyPolicy(result.data.data as InvitePolicySettings);
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    policyLoading.value = false;
  }
}

async function savePolicy() {
  if (policySaving.value) return;
  policySaving.value = true;
  try {
    const payload: Partial<InvitePolicySettings> = {
      enabled: policyForm.enabled,
      requireVerifiedEmail: policyForm.requireVerifiedEmail,
      minRegisterDays: policyForm.minRegisterDays ?? 0,
      monthlyQuota: policyForm.monthlyQuota ?? 0,
      defaultExpireDays: policyForm.defaultNeverExpire
        ? null
        : (policyForm.defaultExpireDays ?? 7),
      allowNeverExpire: policyForm.allowNeverExpire,
      maxExpireDays: policyForm.limitMaxExpire
        ? (policyForm.maxExpireDays ?? 30)
        : null,
    };
    const result = await api.post("/v2/admin/invite/settings", payload);
    if (result.data?.code === 200) {
      message.success("用户邀请规则已保存");
      applyPolicy(result.data.data as InvitePolicySettings);
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    policySaving.value = false;
  }
}

function setTimeDays(day: number) {
  expirationTime.value = new Date().getTime() + 1000 * 60 * 60 * 24 * day;
}

async function send() {
  if (!amount.value || amount.value < 1) return;
  if (timeLimit.value && !expirationTime.value) {
    message.warning("请选择失效时间");
    return;
  }
  generating.value = true;
  try {
    const add = await api.post("/v2/user/invite/new", {
      amount: amount.value,
      expirationTime: timeLimit.value ? expirationTime.value : undefined,
    });
    if (add.data.code === 200) {
      const count = Array.isArray(add.data.data) ? add.data.data.length : amount.value;
      message.success(`已签发 ${count} 个系统邀请码`);
      await fetchCodes();
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    generating.value = false;
  }
}

async function fetchCodes() {
  loading.value = true;
  try {
    const result = await api.get("/v2/admin/invite/list", {
      params: {
        page: page.value,
        pageSize: pageSize.value,
        status: statusFilter.value,
        source: sourceFilter.value,
        keyword: appliedKeyword.value || undefined,
      },
    });
    if (result.data?.code === 200) {
      codes.value = result.data.data.list || [];
      total.value = result.data.data.total || 0;
      const visible = new Set(codes.value.map((item) => item.code));
      checkedRowKeys.value = checkedRowKeys.value.filter((code) =>
        visible.has(code),
      );
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    loading.value = false;
  }
}

function applyFilters() {
  appliedKeyword.value = keyword.value.trim();
  page.value = 1;
  void fetchCodes();
}

function handlePageSizeChange(ps: number) {
  pageSize.value = ps;
  page.value = 1;
  void fetchCodes();
}

async function revokeOne(code: string) {
  revokingCode.value = code;
  try {
    const result = await api.post("/v2/admin/invite/revoke", { codes: [code] });
    if (result.data?.code === 200) {
      const data = result.data.data as { revoked: number; skipped: number };
      message.success(
        data.revoked > 0 ? "邀请码已撤销" : "该邀请码无法撤销（已使用或已撤销）",
      );
      checkedRowKeys.value = checkedRowKeys.value.filter((key) => key !== code);
      await fetchCodes();
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    revokingCode.value = null;
  }
}

async function batchRevoke() {
  if (checkedRowKeys.value.length === 0) return;
  revoking.value = true;
  try {
    const result = await api.post("/v2/admin/invite/revoke", {
      codes: checkedRowKeys.value,
    });
    if (result.data?.code === 200) {
      const data = result.data.data as { revoked: number; skipped: number };
      message.success(
        data.skipped > 0
          ? `已撤销 ${data.revoked} 个，跳过 ${data.skipped} 个`
          : `已撤销 ${data.revoked} 个邀请码`,
      );
      checkedRowKeys.value = [];
      await fetchCodes();
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    revoking.value = false;
  }
}

function inviteLink(code: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/auth/register?invite=${encodeURIComponent(code)}`;
}

function copyCode(code: string) {
  copy(code);
  message.success("已复制邀请码");
}

function copyLink(code: string) {
  copy(inviteLink(code));
  message.success("已复制注册链接");
}

function copySelected() {
  const text = checkedRowKeys.value.join("\n");
  if (!text) return;
  copy(text);
  message.success(`已复制 ${checkedRowKeys.value.length} 个邀请码`);
}

watch([statusFilter, sourceFilter], () => {
  page.value = 1;
  void fetchCodes();
});

watch(lateDays, (day) => {
  if (typeof day === "number" && day >= 1) setTimeDays(day);
});

watch(timeLimit, (enabled) => {
  if (enabled && (!expirationTime.value || expirationTime.value < Date.now())) {
    setTimeDays(lateDays.value || 3);
  }
});

onMounted(() => {
  setTimeDays(lateDays.value);
  void loadPolicy();
  void fetchCodes();
});
</script>
