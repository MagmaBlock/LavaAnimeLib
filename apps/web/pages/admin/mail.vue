<template>
  <div>
    <div
      class="mb-6 flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <div class="text-sm text-gray-500 dark:text-gray-400">站点设置</div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">
          邮件服务
        </h1>
      </div>
      <NButton type="primary" :loading="saving" @click="save">
        <template #icon>
          <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
        </template>
        保存配置
      </NButton>
    </div>

    <NAlert type="info" :bordered="false" class="mb-4 !rounded-xl">
      未配置时站内会隐藏邮箱验证码登录、找回密码与邮箱验证入口，原有账号密码登录不受影响。配置保存后立即生效，无需重启服务。
    </NAlert>

    <NSpin :show="loading">
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <NCard :bordered="false" class="!rounded-xl xl:col-span-2">
          <NForm label-placement="top">
            <NFormItem label="启用邮件服务">
              <div class="flex flex-wrap items-center gap-3">
                <NSwitch v-model:value="form.enabled" />
                <span class="text-sm text-gray-500 dark:text-gray-400">
                  {{
                    form.enabled
                      ? "登录页会显示「邮箱验证码」入口"
                      : "关闭时仅保留账号密码登录"
                  }}
                </span>
              </div>
            </NFormItem>

            <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
              <NFormItem label="SMTP 主机" class="sm:col-span-2">
                <NInput
                  v-model:value="form.host"
                  placeholder="smtpdm.aliyun.com"
                />
              </NFormItem>
              <NFormItem label="端口">
                <NInputNumber
                  v-model:value="form.port"
                  class="w-full"
                  :min="1"
                  :max="65535"
                  :show-button="false"
                />
              </NFormItem>
            </div>

            <NFormItem label="加密方式">
              <NSelect v-model:value="encryptionMode" :options="encryptionOptions" />
            </NFormItem>

            <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              <NFormItem label="用户名">
                <NInput
                  v-model:value="form.user"
                  placeholder="完整发信地址，免认证中继可留空"
                />
              </NFormItem>
              <NFormItem label="密码 / 授权码">
                <NInputGroup>
                  <NInput
                    :value="password"
                    type="password"
                    :placeholder="
                      form.hasPassword
                        ? '已设置，留空则不修改'
                        : '未设置（免认证中继可留空）'
                    "
                    @update:value="onPasswordInput"
                  />
                  <NButton secondary @click="clearStoredPassword">清除</NButton>
                </NInputGroup>
                <div class="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <NTag
                    :type="form.hasPassword ? 'success' : 'default'"
                    size="small"
                    :bordered="false"
                  >
                    {{ form.hasPassword ? "已配置" : "未配置" }}
                  </NTag>
                  <span v-if="clearPassword" class="text-orange-500">
                    保存后将清空已存密码
                  </span>
                  <span class="text-gray-400">
                    密码只保存在服务端，任何接口都不会回传明文。
                  </span>
                </div>
              </NFormItem>
            </div>

            <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              <NFormItem label="发件人地址">
                <NInput
                  v-model:value="form.fromAddress"
                  placeholder="no-reply@example.com"
                />
              </NFormItem>
              <NFormItem label="发件人名称">
                <NInput v-model:value="form.fromName" placeholder="熔岩番剧库" />
              </NFormItem>
            </div>

            <NFormItem label="回复地址（可选）">
              <NInput v-model:value="form.replyTo" placeholder="support@example.com" />
            </NFormItem>
          </NForm>
        </NCard>

        <NCard title="连通性测试" :bordered="false" class="!rounded-xl">
          <div class="space-y-4 text-sm">
            <div class="flex items-center justify-between gap-3">
              <span class="text-gray-500 dark:text-gray-400">当前状态</span>
              <NTag
                :type="form.configured ? 'success' : 'default'"
                size="small"
                :bordered="false"
              >
                {{ form.configured ? "已启用" : "未启用" }}
              </NTag>
            </div>

            <div class="surface-raised rounded-lg p-3 text-xs leading-relaxed dark:bg-zinc-800">
              <template v-if="form.lastTestAt">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-gray-400">最近测试</span>
                  <NTag
                    :type="form.lastTestOk ? 'success' : 'error'"
                    size="small"
                    :bordered="false"
                  >
                    {{ form.lastTestOk ? "成功" : "失败" }}
                  </NTag>
                </div>
                <div class="mt-1 text-gray-500">
                  {{ formatTime(form.lastTestAt) }}
                </div>
                <div
                  v-if="!form.lastTestOk && form.lastTestError"
                  class="mt-2 break-all text-red-500"
                >
                  {{ form.lastTestError }}
                </div>
              </template>
              <span v-else class="text-gray-400">还没有发送过测试邮件</span>
            </div>

            <NFormItem label="测试收件人" :show-feedback="false">
              <NInput
                v-model:value="testTo"
                placeholder="留空则发送到当前管理员邮箱"
              />
            </NFormItem>

            <NButton
              secondary
              class="w-full"
              :loading="testing"
              @click="sendTestMail"
            >
              <template #icon>
                <Icon icon="fluent:send-24-regular" width="16" height="16" />
              </template>
              发送测试邮件
            </NButton>

            <div class="text-xs leading-relaxed text-gray-400">
              测试会使用页面当前填写的内容，不必先保存。阿里云邮件推送建议使用
              SSL / 465，并提前配置发信域名的 SPF、DKIM，否则容易进垃圾箱。
            </div>
          </div>
        </NCard>
      </div>
    </NSpin>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import type { SelectOption } from "naive-ui";

definePageMeta({
  layout: "admin",
});

useHead({ title: "邮件服务" });

interface AdminMailSettings {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user: string;
  fromAddress: string;
  fromName: string;
  replyTo: string;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string;
  hasPassword: boolean;
  configured: boolean;
}

const message = useMessage();
const userStore = useUser();
const mailStatus = useMailStatus();

const loading = ref(true);
const saving = ref(false);
const testing = ref(false);
const password = ref("");
const clearPassword = ref(false);
const testTo = ref("");

const form = ref<AdminMailSettings>({
  enabled: false,
  host: "",
  port: 465,
  secure: true,
  requireTLS: false,
  user: "",
  fromAddress: "",
  fromName: "熔岩番剧库",
  replyTo: "",
  lastTestAt: null,
  lastTestOk: null,
  lastTestError: "",
  hasPassword: false,
  configured: false,
});

const encryptionOptions: SelectOption[] = [
  { label: "SSL / TLS（常用 465）", value: "ssl" },
  { label: "STARTTLS（常用 587）", value: "starttls" },
  { label: "不加密（常用 25，仅内网）", value: "none" },
];

const encryptionMode = computed({
  get: () => {
    if (form.value.secure) return "ssl";
    return form.value.requireTLS ? "starttls" : "none";
  },
  set: (value: string) => {
    if (value === "ssl") {
      form.value.secure = true;
      form.value.requireTLS = false;
      form.value.port = 465;
    } else if (value === "starttls") {
      form.value.secure = false;
      form.value.requireTLS = true;
      form.value.port = 587;
    } else {
      form.value.secure = false;
      form.value.requireTLS = false;
      form.value.port = 25;
    }
  },
});

function applySettings(settings: AdminMailSettings) {
  form.value = { ...form.value, ...settings };
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN");
}

function onPasswordInput(value: string) {
  password.value = value;
  if (value) clearPassword.value = false;
}

function clearStoredPassword() {
  password.value = "";
  clearPassword.value = true;
  message.info("保存后会清空已存密码");
}

function buildPayload() {
  const {
    enabled,
    host,
    port,
    secure,
    requireTLS,
    user,
    fromAddress,
    fromName,
    replyTo,
  } = form.value;

  return {
    enabled,
    host,
    port,
    secure,
    requireTLS,
    user,
    fromAddress,
    fromName,
    replyTo,
  };
}

async function load() {
  loading.value = true;
  try {
    const result = await api.get("/v2/admin/mail/settings");
    if (result.data?.code === 200) applySettings(result.data.data);
  } catch (_error) {
    message.error("加载邮件服务配置失败");
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const result = await api.post("/v2/admin/mail/settings", {
      ...buildPayload(),
      password: password.value,
      clearPassword: clearPassword.value,
    });
    if (result.data?.code === 200) {
      applySettings(result.data.data);
      password.value = "";
      clearPassword.value = false;
      message.success("邮件服务配置已保存");
      // 站内其它页面的邮件入口缓存要立刻更新
      void mailStatus.loadMailStatus(true);
    }
  } catch (_error) {
    message.error("保存邮件服务配置失败");
  } finally {
    saving.value = false;
  }
}

async function refreshTestResult() {
  try {
    const result = await api.get("/v2/admin/mail/settings");
    if (result.data?.code === 200) {
      form.value.lastTestAt = result.data.data.lastTestAt;
      form.value.lastTestOk = result.data.data.lastTestOk;
      form.value.lastTestError = result.data.data.lastTestError;
    }
  } catch {
    /* 只刷新测试结果，失败不打扰用户 */
  }
}

async function sendTestMail() {
  testing.value = true;
  try {
    const result = await api.post("/v2/admin/mail/test", {
      to: testTo.value || undefined,
      config: {
        ...buildPayload(),
        password: password.value,
      },
    });
    if (result.data?.code === 200) {
      const tested = result.data.data.settings;
      form.value.lastTestAt = tested.lastTestAt;
      form.value.lastTestOk = tested.lastTestOk;
      form.value.lastTestError = tested.lastTestError;
      message.success(`测试邮件已发送到 ${result.data.data.to}`);
    }
  } catch (_error) {
    message.error("测试邮件发送失败，请检查下方最近一次测试结果");
    await refreshTestResult();
  } finally {
    testing.value = false;
  }
}

onMounted(async () => {
  await Promise.all([load(), userStore.getUserInfo()]);
  const adminEmail = userStore.userInfo?.email;
  if (adminEmail && !testTo.value) testTo.value = adminEmail;
});
</script>
