<template>
  <div class="flex flex-col h-full">
    <div class="py-5 pl-5 pr-3 flex items-center gap-3">
      <div class="flex-1 min-w-0 text-base font-semibold text-gray-800 dark:text-gray-200">
        管理员后台
      </div>
      <button
        type="button"
        class="glass-circle-btn grid h-10 w-10 shrink-0 place-items-center rounded-pill xl:hidden"
        aria-label="关闭菜单"
        @click="emit('close')"
      >
        <Icon icon="fluent:dismiss-24-regular" width="20" height="20" />
      </button>
    </div>
    <NDivider class="!my-0" />
    <div class="admin-sidebar-menu flex-1 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-4">
      <NMenu
        :value="activeKey"
        :options="menuOptions"
        @update:value="handleMenuClick"
        class="w-full"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { h } from "vue";
import { resolveNavigationMode } from "~/utils/mobile-nav";

const route = useRoute();
const router = useRouter();
const emit = defineEmits<{ navigate: []; close: [] }>();

function renderIcon(icon: string) {
  return () => h(Icon, { icon });
}

function renderGroupLabel(label: string, icon: string) {
  return () =>
    h("span", { class: "inline-flex items-center gap-1.5" }, [
      h(Icon, { icon, width: 14, height: 14 }),
      label,
    ]);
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
    type: "group" as const,
    label: renderGroupLabel("站点设置", "fluent:settings-24-regular"),
    key: "group-site",
    children: [
      {
        label: "主页头图",
        key: "admin-header",
        icon: renderIcon("fluent:image-24-regular"),
      },
      {
        label: "索引页活动",
        key: "admin-index-activity",
        icon: renderIcon("fluent:megaphone-loud-24-regular"),
      },
      {
        label: "新番投票",
        key: "admin-vote",
        icon: renderIcon("fluent:vote-24-regular"),
      },
      {
        label: "站点代码",
        key: "admin-site-code",
        icon: renderIcon("fluent:code-24-regular"),
      },
      {
        label: "站点信息",
        key: "admin-site-info",
        icon: renderIcon("fluent:info-24-regular"),
      },
      {
        label: "首页推荐位",
        key: "admin-home-collection",
        icon: renderIcon("fluent:star-24-regular"),
      },
      {
        label: "邮件服务",
        key: "admin-mail",
        icon: renderIcon("fluent:mail-24-regular"),
      },
    ],
  },
  {
    type: "group" as const,
    label: renderGroupLabel("番剧与文件", "fluent:collections-24-regular"),
    key: "group-media",
    children: [
      {
        label: "番剧编辑",
        key: "admin-anime",
        icon: renderIcon("fluent:movies-and-tv-24-regular"),
      },
      {
        label: "存储节点",
        key: "admin-drive",
        icon: renderIcon("fluent:server-24-regular"),
      },
      {
        label: "文件索引",
        key: "admin-file-index",
        icon: renderIcon("fluent:folder-open-24-regular"),
      },
      {
        label: "Bangumi 缓存",
        key: "admin-bangumi-cache",
        icon: renderIcon("fluent:database-24-regular"),
      },
      {
        label: "封面图镜像",
        key: "admin-bangumi-image",
        icon: renderIcon("fluent:image-multiple-24-regular"),
      },
      {
        label: "弹幕源",
        key: "admin-danmaku",
        icon: renderIcon("fluent:chat-bubbles-24-regular"),
      },
    ],
  },
  {
    type: "group" as const,
    label: renderGroupLabel("用户与权限", "fluent:people-24-regular"),
    key: "group-users",
    children: [
      {
        label: "用户管理",
        key: "admin-user",
        icon: renderIcon("fluent:people-24-regular"),
      },
      {
        label: "实时在线",
        key: "admin-online",
        icon: renderIcon("fluent:eye-24-regular"),
      },
      {
        label: "邀请码管理",
        key: "admin-invite",
        icon: renderIcon("fluent:key-24-regular"),
      },
    ],
  },
];

const activeKey = computed(() => {
  return (route.name as string) ?? null;
});

function handleMenuClick(key: string) {
  const target = { name: key, path: "" };
  const mode = resolveNavigationMode(route, target);
  if (mode === "replace") {
    router.replace(target);
  } else {
    router.push(target);
  }
  emit("navigate");
}
</script>
