<template>
  <div>
    <div class="mb-6 flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-gray-500 dark:text-gray-400">站点设置</div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">站点信息</h1>
      </div>
      <NButton type="primary" :loading="submitting" @click="handleSubmit">
        <template #icon>
          <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
        </template>
        保存
      </NButton>
    </div>

    <NAlert type="info" :bordered="false" class="mb-4 !rounded-xl">
      站点名与描述保存后刷新页面即可生效，无需重新构建。PWA 的安装名称与短名由构建时的 manifest 决定，本次保存不会改变它；页面标题和描述不受影响。
    </NAlert>

    <NCard title="名称与描述" :bordered="false" class="!rounded-xl">
      <NSpin :show="loading">
        <NForm label-placement="left" label-width="auto">
          <NFormItem label="站点名">
            <NInput
              v-model:value="form.name"
              placeholder="例如：熔岩番剧库 LavaAnimeLib"
            />
          </NFormItem>
          <NFormItem label="PWA 短名（构建期）">
            <NInput
              v-model:value="form.shortName"
              placeholder="例如：熔岩番剧库"
            />
          </NFormItem>
          <NFormItem label="页面描述">
            <NInput
              v-model:value="form.description"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 6 }"
              placeholder="用于搜索引擎与分享卡片的页面描述"
            />
          </NFormItem>
        </NForm>
      </NSpin>
      <div class="text-xs text-gray-400 dark:text-gray-500">
        留空或尚未保存时使用原有缺省值；浏览器标题会显示为「页面标题 - 站点名」。
      </div>
    </NCard>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { DEFAULT_SITE_INFO, normalizeSiteInfo } from "~/utils/site-info";

definePageMeta({
  layout: "admin",
});

useHead({ title: "站点信息" });

const message = useMessage();
const loading = ref(true);
const submitting = ref(false);
const form = ref({ ...DEFAULT_SITE_INFO });

async function load() {
  loading.value = true;
  try {
    const response = await api.get("/v2/site/setting/get", {
      params: { key: "siteInfo" },
      noCatch: true,
    });
    form.value = normalizeSiteInfo(response.data?.data);
  } catch {
    form.value = { ...DEFAULT_SITE_INFO };
  } finally {
    loading.value = false;
  }
}

async function handleSubmit() {
  submitting.value = true;
  try {
    const response = await api.post("/v2/site/setting/set", {
      key: "siteInfo",
      value: {
        name: form.value.name.trim() || DEFAULT_SITE_INFO.name,
        shortName: form.value.shortName.trim() || DEFAULT_SITE_INFO.shortName,
        description:
          form.value.description.trim() || DEFAULT_SITE_INFO.description,
      },
    });
    if (response.data?.code === 200) {
      message.success("站点信息更新成功");
    }
  } catch {
    message.error("提交失败");
  } finally {
    submitting.value = false;
  }
}

onMounted(load);
</script>
