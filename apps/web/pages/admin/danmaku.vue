<template>
  <div>
    <div class="mb-4 flex flex-wrap items-center justify-end gap-2">
      <NButton type="primary" :loading="saving" @click="save">
        <template #icon>
          <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
        </template>
        保存配置
      </NButton>
    </div>

    <NAlert type="info" :bordered="false" class="mb-4">
      支持官方弹弹play 或自建 huangxd-/danmu_api。配置保存后立即生效，无需重启服务；弹幕仅对已绑定 Bangumi 的番剧开放，未绑定 Bangumi 的番剧不会展示弹幕入口。
    </NAlert>

    <NSpin :show="loading">
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <NCard :bordered="false" class="xl:col-span-2">
          <NForm label-placement="top">
            <NFormItem label="启用弹幕服务">
              <div class="flex flex-wrap items-center gap-3">
                <NSwitch v-model:value="form.enabled" />
                <span class="text-sm text-gray-500 dark:text-gray-400">
                  {{
                    form.enabled
                      ? "播放页会对已绑定 Bangumi 的番剧自动匹配并加载弹幕"
                      : "关闭后所有播放页隐藏弹幕控件，后端也不会请求弹幕源"
                  }}
                </span>
              </div>
            </NFormItem>

            <NFormItem label="上游地址（baseUrl）">
              <NInput
                v-model:value="form.baseUrl"
                placeholder="https://api.dandanplay.net 或 http://127.0.0.1:9321/<TOKEN>"
              />
              <template #feedback>
                <div class="text-xs leading-relaxed text-gray-400">
                  官方弹弹play 默认填
                  <span class="font-mono">https://api.dandanplay.net</span>；自建
                  danmu_api 请填站点根地址并保留访问令牌路径，例如
                  <span class="font-mono">http://127.0.0.1:9321/my-token</span>（不要带
                  <span class="font-mono">/api/v2</span>，尾部斜杠会自动去除）。
                </div>
              </template>
            </NFormItem>

            <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              <NFormItem label="AppId">
                <NInput
                  v-model:value="form.appId"
                  placeholder="官方弹弹play 必填；自建免签名可留空"
                />
              </NFormItem>
              <NFormItem label="AppSecret">
                <NInputGroup>
                  <NInput
                    :value="appSecret"
                    type="password"
                    :placeholder="
                      form.hasAppSecret
                        ? '已设置，留空则不修改'
                        : '官方弹弹play 必填；自建免签名可留空'
                    "
                    @update:value="onAppSecretInput"
                  />
                  <NButton secondary @click="clearStoredAppSecret">清除</NButton>
                </NInputGroup>
                <template #feedback>
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <NTag
                      :type="form.hasAppSecret ? 'success' : 'default'"
                      size="small"
                      :bordered="false"
                    >
                      {{ form.hasAppSecret ? "已配置" : "未配置" }}
                    </NTag>
                    <span v-if="clearAppSecret" class="text-orange-500">
                      保存后将清空已存密钥
                    </span>
                    <span class="text-gray-400">
                      密钥只保存在服务端，任何接口都不会回传明文。
                    </span>
                  </div>
                </template>
              </NFormItem>
            </div>

            <div
              class="mb-4 rounded-control bg-gray-50 p-3 text-xs leading-relaxed text-gray-500 dark:bg-zinc-800 dark:text-zinc-400"
            >
              <div class="mb-1 font-medium text-gray-600 dark:text-zinc-300">
                鉴权方式自动选择
              </div>
              <div>
                · 填写 AppId + AppSecret：自动使用官方签名模式（兼容官方弹弹play 与开启签名校验的自建 danmu_api）。
              </div>
              <div>
                · 自建 danmu_api 且未填凭证：自动使用免签名模式，直接请求
                <span class="font-mono">&lt;baseUrl&gt;/api/v2/...</span>。
              </div>
              <div>
                · 官方弹弹play 域名缺少任一凭证：视为未配置，不会发起请求。
              </div>
            </div>

            <div
              class="mb-4 rounded-control bg-gray-50 p-3 text-xs leading-relaxed text-gray-500 dark:bg-zinc-800 dark:text-zinc-400"
            >
              <div class="mb-1 font-medium text-gray-600 dark:text-zinc-300">
                自建 danmu_api 源优先级（强烈建议）
              </div>
              <div>
                自建 <span class="font-mono">danmu_api</span> 可通过环境变量
                <span class="font-mono">SOURCE_ORDER</span>
                配置只启用动漫常用平台以及源优先级（未列入的源不会启用，越靠前越优先参与自动匹配 / 搜索）。
              </div>
              <div class="mt-1 break-all">
                例：<span class="font-mono text-gray-600 dark:text-zinc-300">SOURCE_ORDER=bilibili,bahamut,dandan,tencent,youku,iqiyi,imgo,migu,360</span>
                （优先动漫原生弹幕平台，避免默认命中非主流视频站；本站候选列表也会按动漫平台加权排序）。
              </div>
            </div>

            <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              <NFormItem label="简繁转换（chConvert）">
                <NSelect
                  v-model:value="form.chConvert"
                  :options="chConvertOptions"
                />
                <template #feedback>
                  <div class="text-xs leading-relaxed text-gray-400">
                    仅对官方弹弹play 生效；自建 danmu_api 请在其环境变量中设置
                    <span class="font-mono">DANMU_SIMPLIFIED_TRADITIONAL</span>。
                  </div>
                </template>
              </NFormItem>

              <NFormItem label="弹幕缓存时长（分钟）">
                <NInputNumber
                  v-model:value="form.cacheTtlMinutes"
                  class="w-full"
                  :min="5"
                  :max="1440"
                  :show-button="false"
                />
                <template #feedback>
                  <div class="text-xs leading-relaxed text-gray-400">
                    范围 5–1440 分钟，默认 30。自建 danmu_api 默认约 1 分钟 3
                    次限流，建议配合本站缓存（如 30–60 分钟）或调大其
                    <span class="font-mono">RATE_LIMIT_MAX_REQUESTS</span>。
                  </div>
                </template>
              </NFormItem>
            </div>
          </NForm>
        </NCard>

        <NCard title="连通性测试" :bordered="false">
          <div class="space-y-4 text-sm">
            <div class="flex items-start justify-between gap-3">
              <span class="shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400">当前状态</span>
              <div class="flex flex-wrap items-center justify-end gap-1.5">
                <NTag
                  :type="form.configured ? 'success' : 'default'"
                  size="small"
                  :bordered="false"
                >
                  {{ form.configured ? (form.enabled ? "已启用" : "已停用") : "未配置" }}
                </NTag>
                <NTag size="small" :bordered="false">
                  {{ form.upstreamMode === "official" ? "官方弹弹play" : "自建 danmu_api" }}
                </NTag>
                <NTag size="small" :bordered="false">
                  {{ form.authMode === "signature" ? "签名模式" : "免签名模式" }}
                </NTag>
              </div>
            </div>

            <div
              class="surface-raised rounded-control p-3 text-xs leading-relaxed dark:bg-zinc-800"
            >
              <template v-if="latestTestAt">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-gray-400">最近测试</span>
                  <NTag
                    :type="latestTestOk ? 'success' : 'error'"
                    size="small"
                    :bordered="false"
                  >
                    {{ latestTestOk ? "成功" : "失败" }}
                  </NTag>
                </div>
                <div class="mt-1 text-gray-500">
                  {{ formatTime(latestTestAt) }}
                  <span v-if="latestLatencyMs != null"> · {{ latestLatencyMs }}ms</span>
                </div>
                <div
                  v-if="latestTestMessage"
                  class="mt-2 break-all"
                  :class="latestTestOk ? 'text-gray-500' : 'text-red-500'"
                >
                  {{ latestTestMessage }}
                </div>
                <div
                  v-if="latestTestFromForm"
                  class="mt-1 text-orange-500"
                >
                  使用当前未保存表单测试，未写入保存记录。
                </div>
              </template>
              <span v-else class="text-gray-400">还没有测试过弹幕源连接</span>
            </div>

            <NButton
              secondary
              class="w-full"
              :loading="testing"
              @click="testConnection"
            >
              <template #icon>
                <Icon icon="fluent:flash-24-regular" width="16" height="16" />
              </template>
              测试连接
            </NButton>

            <div class="text-xs leading-relaxed text-gray-400">
              使用毫秒级空关键词探针
              <span class="font-mono">GET &lt;baseUrl&gt;/api/v2/search/anime?keyword=</span>
              （8 秒超时，并校验返回包含 animes 数组，避免把 HTML 200 误判为成功）。
              表单有未保存的连接修改时直接测试当前表单值且不写入最近测试记录；无修改时测试已保存配置并记录结果。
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
import type {
  DanmakuSettingsInput,
  DanmakuSettingsView,
  DanmakuTestResult,
} from "@lavaanime/shared";

definePageMeta({
  layout: "admin",
});

useHead({ title: "弹幕源" });

const message = useMessage();

const DEFAULT_FORM: DanmakuSettingsView = {
  enabled: true,
  baseUrl: "https://api.dandanplay.net",
  appId: "",
  hasAppSecret: false,
  chConvert: 0,
  cacheTtlMinutes: 30,
  configured: false,
  upstreamMode: "official",
  authMode: "none",
  lastTestAt: null,
  lastTestOk: null,
  lastTestMessage: null,
};

const loading = ref(true);
const saving = ref(false);
const testing = ref(false);
const appSecret = ref("");
const clearAppSecret = ref(false);
const form = ref<DanmakuSettingsView>({ ...DEFAULT_FORM });
const savedConnection = ref({
  baseUrl: DEFAULT_FORM.baseUrl,
  appId: DEFAULT_FORM.appId,
});

const testResult = ref<{
  at: string;
  ok: boolean;
  message: string;
  latencyMs: number | null;
  fromForm: boolean;
} | null>(null);

const chConvertOptions: SelectOption[] = [
  { label: "不转换（0）", value: 0 },
  { label: "转为简体中文（1）", value: 1 },
  { label: "转为繁体中文（2）", value: 2 },
];

const connectionDirty = computed(() => {
  return (
    form.value.baseUrl.trim() !== savedConnection.value.baseUrl ||
    form.value.appId.trim() !== savedConnection.value.appId ||
    appSecret.value.trim() !== "" ||
    clearAppSecret.value
  );
});

const latestTestAt = computed(() => {
  if (testResult.value) return testResult.value.at;
  return form.value.lastTestAt;
});

const latestTestOk = computed(() => {
  if (testResult.value) return testResult.value.ok;
  return form.value.lastTestOk === true;
});

const latestTestMessage = computed(() => {
  if (testResult.value) return testResult.value.message;
  return form.value.lastTestMessage ?? "";
});

const latestLatencyMs = computed(() => {
  if (testResult.value) return testResult.value.latencyMs;
  return null;
});

const latestTestFromForm = computed(
  () => Boolean(testResult.value?.fromForm),
);

function errorMessageOf(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { message?: unknown } } })?.response
    ?.data;
  if (typeof data?.message === "string" && data.message.trim()) {
    return data.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function applySettings(settings: DanmakuSettingsView) {
  form.value = { ...DEFAULT_FORM, ...settings };
  savedConnection.value = {
    baseUrl: form.value.baseUrl.trim(),
    appId: form.value.appId.trim(),
  };
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN");
}

function onAppSecretInput(value: string) {
  appSecret.value = value;
  if (value) clearAppSecret.value = false;
}

function clearStoredAppSecret() {
  appSecret.value = "";
  clearAppSecret.value = true;
  message.info("保存后会清空已存 AppSecret");
}

function buildSavePayload(): DanmakuSettingsInput {
  const payload: DanmakuSettingsInput = {
    enabled: form.value.enabled,
    baseUrl: form.value.baseUrl.trim(),
    appId: form.value.appId.trim(),
    chConvert: form.value.chConvert,
    cacheTtlMinutes: form.value.cacheTtlMinutes ?? 30,
  };
  if (appSecret.value.trim() !== "") {
    payload.appSecret = appSecret.value.trim();
  }
  if (clearAppSecret.value) payload.clearAppSecret = true;
  return payload;
}

function buildTestOverridePayload(): DanmakuSettingsInput {
  const payload: DanmakuSettingsInput = {
    baseUrl: form.value.baseUrl.trim(),
    appId: form.value.appId.trim(),
  };
  if (appSecret.value.trim() !== "") {
    payload.appSecret = appSecret.value.trim();
  }
  if (clearAppSecret.value) payload.clearAppSecret = true;
  return payload;
}

async function load() {
  loading.value = true;
  try {
    const result = await api.get("/v2/admin/danmaku/settings", {
      noCatch: true,
    });
    if (result.data?.code === 200) {
      applySettings(result.data.data as DanmakuSettingsView);
    }
  } catch (error) {
    message.error(errorMessageOf(error, "加载弹幕源配置失败"));
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const result = await api.post(
      "/v2/admin/danmaku/settings",
      buildSavePayload(),
      { noCatch: true },
    );
    if (result.data?.code === 200) {
      applySettings(result.data.data as DanmakuSettingsView);
      appSecret.value = "";
      clearAppSecret.value = false;
      testResult.value = null;
      message.success("弹幕源配置已保存");
    }
  } catch (error) {
    message.error(errorMessageOf(error, "保存弹幕源配置失败"));
  } finally {
    saving.value = false;
  }
}

async function testConnection() {
  testing.value = true;
  const fromForm = connectionDirty.value;
  try {
    const result = fromForm
      ? await api.post("/v2/admin/danmaku/test", buildTestOverridePayload(), {
          noCatch: true,
        })
      : await api.post("/v2/admin/danmaku/test", undefined, {
          noCatch: true,
        });
    if (result.data?.code === 200) {
      const tested = result.data.data as DanmakuTestResult;
      const at = tested.lastTestAt ?? new Date().toISOString();
      testResult.value = {
        at,
        ok: tested.ok,
        message: tested.message,
        latencyMs: typeof tested.latencyMs === "number" ? tested.latencyMs : null,
        fromForm,
      };
      if (!fromForm) {
        form.value.lastTestAt = tested.lastTestAt ?? at;
        form.value.lastTestOk = tested.ok;
        form.value.lastTestMessage = tested.message;
      }
      if (tested.ok) {
        message.success("弹幕源连接正常");
      } else {
        message.error(`弹幕源连接失败：${tested.message}`);
      }
    }
  } catch (error) {
    const text = errorMessageOf(error, "弹幕源连接测试失败");
    testResult.value = {
      at: new Date().toISOString(),
      ok: false,
      message: text,
      latencyMs: null,
      fromForm,
    };
    message.error(text);
  } finally {
    testing.value = false;
  }
}

onMounted(async () => {
  await load();
});
</script>
