<template>
  <div>
    <div class="mb-6 flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-gray-500 dark:text-gray-400">内容管理</div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">封面图镜像</h1>
      </div>
      <NButton type="primary" :loading="saving" @click="save">
        <template #icon>
          <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
        </template>
        保存配置
      </NButton>
    </div>

    <NSpin :show="loading">
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <NCard :bordered="false" class="!rounded-xl xl:col-span-2">
          <NForm label-placement="left" label-width="120" :show-feedback="false">
            <NFormItem label="启用镜像">
              <div class="flex items-center gap-3">
                <NSwitch v-model:value="form.enabled" />
                <span class="text-sm text-gray-500 dark:text-gray-400">
                  {{ form.enabled ? '封面图将使用下方镜像地址' : '关闭时使用 Bangumi 原站地址，不改动图片地址' }}
                </span>
              </div>
            </NFormItem>

            <NFormItem label="镜像地址">
              <div class="w-full space-y-1">
                <NInput v-model:value="form.baseUrl" placeholder="https://images.example.com/bgm/" />
                <div class="text-xs leading-relaxed text-gray-400">
                  替换原地址的 https://lain.bgm.tv ，可以带路径前缀；必须是以 http:// 或 https:// 开头的完整地址。
                </div>
              </div>
            </NFormItem>

            <NFormItem label="图片尺寸">
              <div class="w-full space-y-1">
                <NSelect v-model:value="form.size" :options="sizeOptions" />
                <div class="text-xs leading-relaxed text-gray-400">
                  对应 Bangumi 图片路径中的尺寸段，默认 large（/l/）。尺寸越大越清晰，也越占流量。
                </div>
              </div>
            </NFormItem>

            <NFormItem label="后缀或请求参数">
              <div class="w-full space-y-1">
                <NInput v-model:value="form.suffix" placeholder="/poster 或 ?x-oss-process=..." />
                <div class="text-xs leading-relaxed text-gray-400">
                  追加在封面图地址末尾，用于触发镜像站或 OSS 压缩；留空表示不追加。仅在开启镜像时生效。
                </div>
              </div>
            </NFormItem>
          </NForm>
        </NCard>

        <NCard title="地址示例" :bordered="false" class="!rounded-xl">
          <div class="space-y-3 text-sm">
            <div>
              <div class="mb-1 text-xs text-gray-400">Bangumi 原站地址</div>
              <div class="surface-raised break-all rounded-lg p-2 font-mono text-xs text-gray-600 dark:bg-zinc-800 dark:text-gray-300">
                {{ sampleOriginal }}
              </div>
            </div>
            <div>
              <div class="mb-1 text-xs text-gray-400">保存后前端拿到的地址</div>
              <div class="surface-raised break-all rounded-lg p-2 font-mono text-xs text-gray-600 dark:bg-zinc-800 dark:text-gray-300">
                {{ sampleResult }}
              </div>
            </div>
            <div class="text-xs leading-relaxed text-gray-400">
              只替换来自 Bangumi 图片站的地址；管理员上传或填写的其它封面不会被改动。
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

useHead({ title: "封面图镜像" });

type BangumiImageSize = "large" | "common" | "medium" | "small" | "grid";

interface BangumiImageSettings {
  enabled: boolean;
  baseUrl: string;
  size: BangumiImageSize;
  suffix: string;
}

const message = useMessage();
const loading = ref(true);
const saving = ref(false);
const form = ref<BangumiImageSettings>({
  enabled: false,
  baseUrl: "https://lain.bgm.tv",
  size: "large",
  suffix: "/poster",
});

const sizeOptions: Array<SelectOption & { value: BangumiImageSize }> = [
  { label: "large（/l/）大图，默认", value: "large" },
  { label: "common（/c/）通用", value: "common" },
  { label: "medium（/m/）中等", value: "medium" },
  { label: "small（/s/）小图", value: "small" },
  { label: "grid（/g/）网格", value: "grid" },
];

const sizeSegments: Record<BangumiImageSize, string> = {
  large: "l",
  common: "c",
  medium: "m",
  small: "s",
  grid: "g",
};

const sampleOriginal = "https://lain.bgm.tv/pic/cover/l/17/c7/554779_oPitO.jpg";

const sampleResult = computed(() => {
  if (!form.value.enabled) return sampleOriginal;
  const base = form.value.baseUrl.trim().replace(/\/+$/, "");
  if (!base) return sampleOriginal;
  const url = `${base}/pic/cover/${sizeSegments[form.value.size]}/17/c7/554779_oPitO.jpg`;
  return `${url}${form.value.suffix}`;
});

onMounted(async () => {
  try {
    const result = await api.get("/v2/admin/bangumi-image/settings");
    if (result.data?.code === 200) form.value = result.data.data;
  } catch (_error) {
    message.error("加载封面图配置失败");
  } finally {
    loading.value = false;
  }
});

async function save() {
  saving.value = true;
  try {
    const result = await api.post("/v2/admin/bangumi-image/settings", form.value);
    if (result.data?.code === 200) {
      form.value = result.data.data;
      message.success("封面图配置已保存");
    }
  } catch (_error) {
    message.error("保存封面图配置失败");
  } finally {
    saving.value = false;
  }
}
</script>
