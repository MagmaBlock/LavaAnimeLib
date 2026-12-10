<template>
  <div class="flex flex-col h-full">
    <div class="py-5 pl-5 pr-3 flex items-center gap-3">
      <NuxtLink to="/" class="shrink-0">
        <img
          src="/icon.svg"
          alt="Logo"
          class="w-9 h-9 rounded-lg active:brightness-90 active:scale-95 transition"
        />
      </NuxtLink>
      <div class="flex-1 min-w-0">
        <div class="text-base font-semibold text-gray-800 dark:text-gray-200 leading-tight">
          管理员后台
        </div>
        <div class="text-xs text-gray-400 dark:text-gray-500 leading-tight">
          LavaAnime Admin
        </div>
      </div>
      <NButton
        quaternary
        circle
        class="shrink-0 lg:hidden"
        aria-label="关闭菜单"
        @click="emit('close')"
      >
        <template #icon>
          <Icon icon="fluent:dismiss-24-regular" />
        </template>
      </NButton>
    </div>
    <NDivider class="!my-0" />
    <div class="flex-1 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-4">
      <NMenu
        :value="activeKey"
        :expanded-keys="expandedKeys"
        :options="menuOptions"
        @update:value="handleMenuClick"
        @update:expanded-keys="handleExpandedKeys"
        class="w-full"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { h } from "vue";

const route = useRoute();
const router = useRouter();
const emit = defineEmits<{ navigate: []; close: [] }>();

function renderIcon(icon: string) {
  return () => h(Icon, { icon });
}

const menuOptions = [
  {
    label: "仪表盘",
    key: "admin",
    icon: renderIcon("fluent:board-24-regular"),
  },
  {
    type: "divider" as const,
    key: "d1",
  },
  {
    label: "内容管理",
    key: "content-group",
    icon: renderIcon("fluent:collections-24-regular"),
    children: [
      { label: "主页头图", key: "admin-header" },
      { label: "索引页活动", key: "admin-index-activity" },
      { label: "站点代码", key: "admin-site-code" },
      { label: "站点信息", key: "admin-site-info" },
      { label: "首页推荐位", key: "admin-home-collection" },
      { label: "存储节点", key: "admin-drive" },
      { label: "文件索引", key: "admin-file-index" },
      { label: "Bangumi 缓存", key: "admin-bangumi-cache" },
      { label: "封面图镜像", key: "admin-bangumi-image" },
      { label: "番剧编辑", key: "admin-anime" },
    ],
  },
  {
    type: "divider" as const,
    key: "d2",
  },
  {
    label: "用户管理",
    key: "admin-user",
    icon: renderIcon("fluent:people-24-regular"),
  },
  {
    type: "divider" as const,
    key: "d3",
  },
  {
    label: "邀请码管理",
    key: "admin-invite",
    icon: renderIcon("fluent:key-24-regular"),
  },
];

const expandedKeys = ref(["content-group"]);

const activeKey = computed(() => {
  return (route.name as string) ?? null;
});

function handleMenuClick(key: string) {
  if (key === "content-group") return;
  router.push({ name: key });
  emit("navigate");
}

function handleExpandedKeys(keys: string[]) {
  expandedKeys.value = keys;
}
</script>
