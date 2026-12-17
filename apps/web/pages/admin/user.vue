<template>
  <div>
    <div class="mb-6 px-3">
      <div class="text-sm text-gray-500 dark:text-gray-400">用户管理</div>
      <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">用户列表</h1>
    </div>

    <NCard :bordered="false">
      <NSpin :show="loading">
        <NDataTable
          :columns="columns"
          :data="userList"
          :row-key="rowKey"
          :single-line="false"
          size="small"
          :scroll-x="900"
          max-height="640"
          :pagination="false"
        >
          <template #empty>
            <NEmpty description="暂无用户数据" />
          </template>
        </NDataTable>
        <div v-if="total > 0" class="flex justify-end mt-4">
          <NPagination
            v-model:page="page"
            :page-size="pageSize"
            :item-count="total"
            :page-sizes="[10, 20, 50]"
            show-size-picker
            @update:page="fetchUsers"
            @update:page-size="handlePageSizeChange"
          >
            <template #prefix>
              共 {{ total }} 人
            </template>
          </NPagination>
        </div>
      </NSpin>
    </NCard>

    <UniModal
      v-model:show="showPasswordModal"
      size="sm"
      title="修改用户密码"
    >
      <NForm label-placement="top">
        <NFormItem label="用户">
          <NInput :value="`${selectedUser?.name || '—'}（${selectedUser?.email || '—'}）`" disabled />
        </NFormItem>
        <NFormItem label="新密码" required>
          <NInput v-model:value="newPassword" type="password" placeholder="输入新密码" :minlength="7" :maxlength="64" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NButton secondary @click="showPasswordModal = false">取消</NButton>
        <NButton
          secondary
          type="primary"
          :loading="savingPassword"
          @click="submitPasswordChange"
        >
          确认修改
        </NButton>
      </template>
    </UniModal>

    <UniModal
      v-model:show="showPermissionModal"
      size="md"
      title="编辑用户权限"
    >
      <div class="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-400">
        <span>用户</span>
        <span class="break-all text-gray-600 dark:text-zinc-300">
          {{ selectedUser?.name || "—" }}（{{ selectedUser?.email || "—" }}）
        </span>
      </div>
      <NForm label-placement="top">
        <NFormItem label="管理员权限">
          <div class="flex items-center gap-2">
            <NSwitch v-model:value="permissionForm.admin" />
            <span class="text-xs text-gray-400">可访问管理后台与全部管理接口</span>
          </div>
        </NFormItem>
        <NFormItem label="邀请白名单">
          <div class="flex items-center gap-2">
            <NSwitch v-model:value="permissionForm.invite" />
            <span class="text-xs text-gray-400">
              豁免邮箱验证与注册天数限制
            </span>
          </div>
        </NFormItem>
        <NFormItem label="单人月度额度覆盖">
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
              <NSwitch v-model:value="permissionForm.useQuota" />
              <span class="text-xs text-gray-400">
                {{ permissionForm.useQuota ? "使用单人额度" : "沿用全局月度额度" }}
              </span>
            </div>
            <NInputNumber
              v-if="permissionForm.useQuota"
              v-model:value="permissionForm.inviteQuota"
              :min="0"
              :max="999"
              :show-button="false"
              style="width: 140px"
            >
              <template #suffix>个 / 月</template>
            </NInputNumber>
          </div>
        </NFormItem>
      </NForm>
      <p class="text-xs leading-relaxed text-gray-400">
        邀请白名单与单人额度仅在用户可访问「邀请好友」时生效；关闭单人额度后将沿用全局规则中的每月额度。
      </p>
      <template #footer>
        <NButton secondary @click="showPermissionModal = false">取消</NButton>
        <NButton
          secondary
          type="primary"
          :loading="savingPermission"
          @click="submitPermissionChange"
        >
          保存
        </NButton>
      </template>
    </UniModal>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { h } from "vue";
import dayjs from "dayjs";
import {
  NButton,
  NTag,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NPagination,
  NSpace,
  NSwitch,
  type DataTableColumns,
} from "naive-ui";

definePageMeta({
  layout: "admin",
});

useHead({ title: "用户管理" });

const message = useMessage();

interface UserItem {
  id: number;
  email: string;
  name: string;
  create_time: string | null;
  data: {
    permission?: { admin?: boolean; invite?: boolean; inviteQuota?: number };
    [key: string]: unknown;
  } | null;
}

const userList = ref<UserItem[]>([]);
const loading = ref(true);
const page = ref(1);
const pageSize = ref(20);
const total = ref(0);

const showPasswordModal = ref(false);
const showPermissionModal = ref(false);
const selectedUser = ref<UserItem | null>(null);
const newPassword = ref("");
const savingPassword = ref(false);
const savingPermission = ref(false);
const permissionForm = reactive<{
  admin: boolean;
  invite: boolean;
  useQuota: boolean;
  inviteQuota: number | null;
}>({
  admin: false,
  invite: false,
  useQuota: false,
  inviteQuota: 2,
});

const columns: DataTableColumns<UserItem> = [
  {
    title: "ID",
    key: "id",
    width: 70,
  },
  {
    title: "昵称",
    key: "name",
    width: 150,
    ellipsis: { tooltip: true },
  },
  {
    title: "邮箱",
    key: "email",
    width: 210,
    ellipsis: { tooltip: true },
  },
  {
    title: "权限",
    key: "permission",
    width: 190,
    render(row: UserItem) {
      const tags: ReturnType<typeof h>[] = [];
      if (row.data?.permission?.admin) {
        tags.push(h(NTag, { type: "error", size: "small", bordered: false, class: "mr-1" }, () => "管理员"));
      }
      if (row.data?.permission?.invite) {
        const quota = row.data.permission.inviteQuota;
        const label =
          typeof quota === "number" ? `邀请权限 · 额度 ${quota}` : "邀请权限";
        tags.push(h(NTag, { type: "info", size: "small", bordered: false, class: "mr-1" }, () => label));
      }
      if (tags.length === 0) {
        return h("span", { class: "text-gray-400" }, "普通用户");
      }
      return h("div", { class: "flex flex-wrap gap-1" }, tags);
    },
  },
  {
    title: "注册时间",
    key: "create_time",
    width: 160,
    render(row: UserItem) {
      return row.create_time
        ? h("span", dayjs(row.create_time).format("YYYY-MM-DD HH:mm"))
        : h("span", { class: "text-gray-400" }, "—");
    },
  },
  {
    title: "操作",
    key: "actions",
    width: 170,
    fixed: "right",
    render(row: UserItem) {
      return h(NSpace, { size: "small" }, () => [
        h(
          NButton,
          {
            size: "tiny",
            secondary: true,
            onClick: () => openPasswordModal(row),
          },
          {
            icon: () =>
              h(Icon, {
                icon: "fluent:key-reset-24-regular",
                width: "14",
                height: "14",
              }),
            default: () => "改密",
          },
        ),
        h(
          NButton,
          {
            size: "tiny",
            secondary: true,
            onClick: () => openPermissionModal(row),
          },
          {
            icon: () =>
              h(Icon, {
                icon: "fluent:shield-24-regular",
                width: "14",
                height: "14",
              }),
            default: () => "权限",
          },
        ),
      ]);
    },
  },
];

function rowKey(row: UserItem) {
  return row.id;
}

function handlePageSizeChange(ps: number) {
  pageSize.value = ps;
  page.value = 1;
  fetchUsers();
}

function openPasswordModal(row: UserItem) {
  selectedUser.value = row;
  newPassword.value = "";
  showPasswordModal.value = true;
}

function openPermissionModal(row: UserItem) {
  selectedUser.value = row;
  const permission = row.data?.permission;
  permissionForm.admin = Boolean(permission?.admin);
  permissionForm.invite = Boolean(permission?.invite);
  permissionForm.useQuota = typeof permission?.inviteQuota === "number";
  permissionForm.inviteQuota =
    typeof permission?.inviteQuota === "number" ? permission.inviteQuota : 2;
  showPermissionModal.value = true;
}

async function submitPasswordChange() {
  if (!selectedUser.value) return;
  if (!newPassword.value || newPassword.value.length < 7) {
    message.error("密码至少 7 位");
    return;
  }
  if (!/[a-zA-Z]/.test(newPassword.value)) {
    message.error("密码需包含字母");
    return;
  }

  savingPassword.value = true;
  try {
    const result = await api.post("/v2/user/admin-change-password", {
      userID: selectedUser.value.id,
      password: newPassword.value,
    });
    if (result.data?.code === 200) {
      message.success("密码修改成功");
      showPasswordModal.value = false;
    } else {
      message.error(result.data?.message || "修改失败");
    }
  } catch (_error) {
    message.error("修改密码失败");
  } finally {
    savingPassword.value = false;
  }
}

async function submitPermissionChange() {
  if (!selectedUser.value || savingPermission.value) return;
  let inviteQuota: number | null = null;
  if (permissionForm.useQuota) {
    const quota = permissionForm.inviteQuota;
    if (
      typeof quota !== "number" ||
      !Number.isInteger(quota) ||
      quota < 0 ||
      quota > 999
    ) {
      message.warning("单人月度额度需为 0~999 的整数");
      return;
    }
    inviteQuota = quota;
  }

  savingPermission.value = true;
  try {
    const result = await api.post("/v2/user/info/permission", {
      userID: selectedUser.value.id,
      permission: {
        admin: permissionForm.admin,
        invite: permissionForm.invite,
        inviteQuota,
      },
    });
    if (result.data?.code === 200) {
      message.success("权限已更新");
      showPermissionModal.value = false;
      await fetchUsers();
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    savingPermission.value = false;
  }
}

async function fetchUsers() {
  loading.value = true;
  try {
    const result = await api.get("/v2/user/list", {
      params: { page: page.value, pageSize: pageSize.value },
    });
    if (result.data?.code === 200) {
      userList.value = result.data.data.list || [];
      total.value = result.data.data.total || 0;
    }
  } catch (_error) {
    message.error("获取用户列表失败");
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  fetchUsers();
});
</script>
