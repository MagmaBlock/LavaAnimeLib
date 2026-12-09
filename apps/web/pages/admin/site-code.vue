<template>
  <div>
    <div class="mb-6 flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-gray-500 dark:text-gray-400">站点设置</div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">站点代码</h1>
      </div>
      <NButton type="primary" :loading="submitting" @click="handleSubmit">
        <template #icon>
          <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
        </template>
        保存
      </NButton>
    </div>

    <NAlert type="info" :bordered="false" class="mb-4 !rounded-xl">
      留空表示不注入任何代码，本地和测试环境保持为空。保存后刷新页面生效，代码仅在页面加载时注入一次。
    </NAlert>

    <NCard title="自定义 HTML" :bordered="false" class="!rounded-xl">
      <NSpin :show="loading">
        <NInput
          v-model:value="value"
          type="textarea"
          placeholder="例如：&#10;<script src=&quot;https://umami.example.com/script.js&quot; data-website-id=&quot;...&quot;></script>&#10;<script>console.log('analytics ready')</script>&#10;<meta name=&quot;example&quot; content=&quot;value&quot;>"
          :autosize="{ minRows: 14, maxRows: 32 }"
          class="font-mono"
        />
      </NSpin>
      <div class="mt-3 text-xs text-gray-400 dark:text-gray-500">
        支持 script、meta、link 等标签；script 会真正执行，请只填写可信代码。
      </div>
    </NCard>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";

definePageMeta({
  layout: "admin",
});

useHead({ title: "站点代码" });

const message = useMessage();
const value = ref("");
const loading = ref(true);
const submitting = ref(false);

async function load() {
  loading.value = true;
  try {
    const response = await api.get("/v2/site/setting/get", {
      params: { key: "siteCustomHtml" },
      noCatch: true,
    });
    value.value = typeof response.data?.data === "string" ? response.data.data : "";
  } catch {
    value.value = "";
  } finally {
    loading.value = false;
  }
}

async function handleSubmit() {
  submitting.value = true;
  try {
    const response = await api.post("/v2/site/setting/set", {
      key: "siteCustomHtml",
      value: value.value,
    });
    if (response.data?.code === 200) {
      message.success("站点代码更新成功");
    }
  } catch (_error) {
    message.error("提交失败");
  } finally {
    submitting.value = false;
  }
}

onMounted(load);
</script>
