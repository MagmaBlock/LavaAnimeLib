<template>
  <div>
    <div class="mb-6 flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-gray-500 dark:text-gray-400">内容管理</div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">弹幕源设置</h1>
      </div>
      <NSpace size="small">
        <NButton secondary :loading="testing" @click="testConnection">
          <template #icon>
            <Icon icon="fluent:plug-connected-24-regular" width="16" height="16" />
          </template>
          测试连接
        </NButton>
        <NButton type="primary" :loading="submitting" @click="submitData">
          <template #icon>
            <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
          </template>
          保存
        </NButton>
      </NSpace>
    </div>

    <NSpin :show="loading">
      <NCard :bordered="false" size="small" class="!rounded-xl">
        <template #header>
          <div class="flex items-center gap-2">
            <span>弹弹play 开放弹幕网络</span>
            <NTag :type="form.configured ? 'success' : 'warning'" size="small" :bordered="false">
              {{ form.configured ? "已启用" : "未启用" }}
            </NTag>
          </div>
        </template>

        <NForm label-placement="top" class="max-w-2xl">
          <NFormItem label="上游地址">
            <NInput v-model:value="form.host" placeholder="https://api.dandanplay.net" />
          </NFormItem>
          <NFormItem label="AppId">
            <NInput v-model:value="form.appId" placeholder="开发者中心应用的 AppId" />
          </NFormItem>
          <NFormItem label="AppSecret">
            <NInput
              v-model:value="form.appSecret"
              type="password"
              show-password-on="click"
              placeholder="开发者中心应用的任一 AppSecret"
            />
          </NFormItem>
        </NForm>

        <NAlert type="info" :bordered="false" class="max-w-2xl">
          在 <a class="text-blue-500" href="https://dev.dandanplay.com" target="_blank" rel="noopener noreferrer">弹弹play 开发者中心</a>
          注册并创建应用，审核通过后即可获得 AppId 与 AppSecret。<br />
          AppId 与 AppSecret 都填写后弹幕功能才会启用；未启用时前端不展示弹幕入口，播放不受影响。<br />
          凭证仅保存在服务端 settings 表中，用于签名请求，不会下发给浏览器。
        </NAlert>
      </NCard>
    </NSpin>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";

definePageMeta({
  layout: "admin",
});

useHead({ title: "弹幕源设置" });

const message = useMessage();

const loading = ref(true);
const submitting = ref(false);
const testing = ref(false);

const form = reactive({
  host: "",
  appId: "",
  appSecret: "",
  configured: false,
});

async function submitData() {
  submitting.value = true;
  try {
    const result = await api.post("/v2/admin/danmaku/settings", {
      host: form.host,
      appId: form.appId,
      appSecret: form.appSecret,
    });
    Object.assign(form, result.data.data);
    message.success(
      form.configured ? "已保存，弹幕功能已启用" : "已保存，弹幕功能当前未启用"
    );
  } catch {
    message.error("保存失败");
  } finally {
    submitting.value = false;
  }
}

async function testConnection() {
  testing.value = true;
  try {
    const result = await api.post("/v2/admin/danmaku/test");
    const { ok, message: text } = result.data.data as { ok: boolean; message: string };
    if (ok) message.success(text);
    else message.error(text);
  } catch {
    message.error("测试请求失败");
  } finally {
    testing.value = false;
  }
}

onMounted(async () => {
  loading.value = true;
  try {
    const result = await api.get("/v2/admin/danmaku/settings");
    Object.assign(form, result.data.data);
  } catch {
    message.error("读取弹幕设置失败");
  }
  loading.value = false;
});
</script>
