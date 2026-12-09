<template>
  <div>
    <div class="mb-6 flex flex-col gap-3 px-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div class="text-sm text-gray-500 dark:text-gray-400">内容管理</div>
        <h1 class="text-xl font-semibold text-gray-900 dark:text-gray-100">首页推荐位</h1>
      </div>
      <NButton type="primary" :loading="submitting" @click="handleSubmit">
        <template #icon>
          <Icon icon="fluent:cloud-arrow-up-24-regular" width="16" height="16" />
        </template>
        保存
      </NButton>
    </div>

    <NAlert type="info" :bordered="false" class="mb-4 !rounded-xl">
      首页按这里的顺序逐个展示合集，每个合集里再按分组展示番剧。尚未保存过时，这里显示的是当前首页正在使用的内容。保存后刷新首页即可看到变化，无需重新构建。
    </NAlert>

    <NSpin :show="loading">
      <NEmpty
        v-if="!loading && collections.length === 0"
        description="暂无合集，点击下方按钮添加"
      />

      <div class="space-y-4">
        <NCard
          v-for="(collection, collectionIndex) in collections"
          :key="collectionIndex"
          :bordered="false"
          class="!rounded-xl"
        >
          <template #header>
            <div class="flex items-center gap-2">
              <span>合集 #{{ collectionIndex + 1 }}</span>
              <NTag size="small" round>
                {{ collection.content.length }} 个分组
              </NTag>
            </div>
          </template>
          <template #header-extra>
            <NSpace size="small">
              <NButton
                size="tiny"
                :disabled="collectionIndex === 0"
                @click="move(collections, collectionIndex, -1)"
              >
                <template #icon>
                  <Icon icon="fluent:arrow-up-24-regular" width="14" height="14" />
                </template>
              </NButton>
              <NButton
                size="tiny"
                :disabled="collectionIndex === collections.length - 1"
                @click="move(collections, collectionIndex, 1)"
              >
                <template #icon>
                  <Icon icon="fluent:arrow-down-24-regular" width="14" height="14" />
                </template>
              </NButton>
              <NPopconfirm @positive-click="removeCollection(collectionIndex)">
                <template #trigger>
                  <NButton size="tiny" type="error" secondary>
                    <template #icon>
                      <Icon icon="fluent:delete-24-regular" width="14" height="14" />
                    </template>
                  </NButton>
                </template>
                确定删除整个合集？里面的分组和番剧也会一起删除。
              </NPopconfirm>
            </NSpace>
          </template>

          <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <NInputGroup>
              <NInputGroupLabel>合集标题</NInputGroupLabel>
              <NInput v-model:value="collection.title" placeholder="例如：🌈2023年4月春季新番推荐" />
            </NInputGroup>
            <NInputGroup>
              <NInputGroupLabel>副标题</NInputGroupLabel>
              <NInput v-model:value="collection.subtitle" placeholder="可留空" />
            </NInputGroup>
            <NInputGroup>
              <NInputGroupLabel>合集标识</NInputGroupLabel>
              <NInput v-model:value="collection.id" placeholder="例如：2023-04，可留空" />
            </NInputGroup>
            <NInputGroup>
              <NInputGroupLabel>背景图</NInputGroupLabel>
              <NInput v-model:value="collection.background" placeholder="预留字段，当前首页未使用" />
            </NInputGroup>
          </div>

          <div class="mt-4 space-y-3">
            <div
              v-for="(group, groupIndex) in collection.content"
              :key="groupIndex"
              class="rounded-lg bg-gray-50 dark:bg-zinc-800 px-4 py-3"
            >
              <div class="flex items-start gap-2">
                <NInput
                  v-model:value="group.title"
                  placeholder="分组标题"
                  class="font-medium"
                />
                <NSpace size="small" :wrap="false">
                  <NButton
                    size="small"
                    :disabled="groupIndex === 0"
                    @click="move(collection.content, groupIndex, -1)"
                  >
                    <template #icon>
                      <Icon icon="fluent:arrow-up-24-regular" width="14" height="14" />
                    </template>
                  </NButton>
                  <NButton
                    size="small"
                    :disabled="groupIndex === collection.content.length - 1"
                    @click="move(collection.content, groupIndex, 1)"
                  >
                    <template #icon>
                      <Icon icon="fluent:arrow-down-24-regular" width="14" height="14" />
                    </template>
                  </NButton>
                  <NPopconfirm @positive-click="collection.content.splice(groupIndex, 1)">
                    <template #trigger>
                      <NButton size="small" type="error" secondary>
                        <template #icon>
                          <Icon icon="fluent:delete-24-regular" width="14" height="14" />
                        </template>
                      </NButton>
                    </template>
                    确定删除该分组？
                  </NPopconfirm>
                </NSpace>
              </div>

              <div class="mt-2">
                <NDynamicTags
                  :value="group.anime.map(String)"
                  :input-props="{ placeholder: '输入番剧 ID 后回车' }"
                  @update:value="(tags: string[]) => (group.anime = parseAnimeIds(tags))"
                />
                <div class="mt-1 text-xs text-gray-400 dark:text-gray-500">
                  共 {{ group.anime.length }} 部番剧；只接受数字 ID，回车添加。
                </div>
              </div>
            </div>

            <NButton dashed block @click="addGroup(collection)">
              <template #icon>
                <Icon icon="fluent:add-24-regular" width="16" height="16" />
              </template>
              添加分组
            </NButton>
          </div>
        </NCard>
      </div>
    </NSpin>

    <NButton dashed block class="mt-4" @click="addCollection">
      <template #icon>
        <Icon icon="fluent:add-24-regular" width="16" height="16" />
      </template>
      添加合集
    </NButton>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import {
  DEFAULT_HOME_COLLECTIONS,
  normalizeHomeCollections,
  parseAnimeIds,
  type HomeCollection,
} from "~/utils/home-collections";

definePageMeta({
  layout: "admin",
});

useHead({ title: "首页推荐位" });

interface CollectionEditor {
  id: string;
  title: string;
  subtitle: string;
  background: string;
  content: { title: string; anime: number[] }[];
}

const message = useMessage();
const loading = ref(true);
const submitting = ref(false);
const collections = ref<CollectionEditor[]>([]);

function cloneDefaults(): CollectionEditor[] {
  return DEFAULT_HOME_COLLECTIONS.map((collection) => ({
    id: collection.id ?? "",
    title: collection.title,
    subtitle: collection.subtitle,
    background: collection.background ?? "",
    content: collection.content.map((group) => ({
      title: group.title,
      anime: [...group.anime],
    })),
  }));
}

function toEditor(value: HomeCollection[]): CollectionEditor[] {
  return value.map((collection) => ({
    id: collection.id ?? "",
    title: collection.title,
    subtitle: collection.subtitle,
    background: collection.background ?? "",
    content: collection.content.map((group) => ({
      title: group.title,
      anime: [...group.anime],
    })),
  }));
}

async function load() {
  loading.value = true;
  try {
    const response = await api.get("/v2/site/setting/get", {
      params: { key: "homeCollections" },
      noCatch: true,
    });
    const data = normalizeHomeCollections(response.data?.data);
    collections.value = data === null ? cloneDefaults() : toEditor(data);
  } catch {
    collections.value = cloneDefaults();
  } finally {
    loading.value = false;
  }
}

function move<T>(list: T[], index: number, offset: number) {
  const target = index + offset;
  if (target < 0 || target >= list.length) return;
  const [item] = list.splice(index, 1);
  list.splice(target, 0, item);
}

function addCollection() {
  collections.value.push({
    id: "",
    title: "新合集",
    subtitle: "",
    background: "",
    content: [{ title: "新分组", anime: [] }],
  });
}

function removeCollection(index: number) {
  collections.value.splice(index, 1);
  message.success("已删除合集");
}

function addGroup(collection: CollectionEditor) {
  collection.content.push({ title: "新分组", anime: [] });
}

async function handleSubmit() {
  if (collections.value.some((collection) => !collection.title.trim())) {
    message.warning("每个合集都需要填写标题");
    return;
  }

  const payload = collections.value.map((collection) => ({
    id: collection.id.trim(),
    title: collection.title.trim(),
    subtitle: collection.subtitle.trim(),
    background: collection.background.trim(),
    content: collection.content.map((group) => ({
      title: group.title.trim(),
      anime: parseAnimeIds(group.anime.map(String)),
    })),
  }));

  submitting.value = true;
  try {
    const response = await api.post("/v2/site/setting/set", {
      key: "homeCollections",
      value: payload,
    });
    if (response.data?.code === 200) {
      message.success("首页推荐位更新成功");
    }
  } catch {
    message.error("提交失败");
  } finally {
    submitting.value = false;
  }
}

onMounted(load);
</script>
