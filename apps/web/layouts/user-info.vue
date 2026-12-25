<template>
  <div class="app-viewport mx-auto flex max-w-[2560px]">
    <!-- 导航栏 -->
    <NavBar class="app-viewport fixed z-50" />
    <!-- 当前路由的界面 -->
    <NScrollbar class="app-scroll-viewport app-viewport mx-auto">
      <div class="mobile-pad-bottom-none lg:pb-0 lg:pl-[84px]">
        <ContainerPage body-class="px-6 pb-6 pt-2 md:px-8 md:pb-8 md:pt-3">
          <template #head>
            <NavBarTopNav
              :title="pageTitle"
              fallback="/user"
              inner-class="px-6 md:px-8"
            />
          </template>
          <ContainerPageLeftMenuRightContent>
            <template #left>
              <NCard
                class="hidden lg:block"
                :bordered="false"
                content-style="padding: 0;"
              >
                <NMenu :options="options" @update:value="handlSelect" />
              </NCard>
              <div
                class="flex gap-2 overflow-x-auto pb-1 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <button
                  v-for="item in options"
                  :key="String(item.key)"
                  type="button"
                  class="shrink-0 whitespace-nowrap rounded-pill px-3.5 py-1.5 text-sm transition"
                  :class="
                    route.path === item.key
                      ? 'bg-blue-100 font-medium text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                      : 'surface-control text-zinc-600 dark:text-zinc-300'
                  "
                  @click="handlSelect(String(item.key), item)"
                >
                  {{ item.label }}
                </button>
              </div>
            </template>
            <template #right>
              <NCard :bordered="false">
                <NuxtPage></NuxtPage>
              </NCard>
            </template>
          </ContainerPageLeftMenuRightContent>
        </ContainerPage>
      </div>
    </NScrollbar>

    <!-- 背景图片和他的特效 -->
    <BackgroundProvider />
  </div>
</template>

<script setup lang="ts">
import type { MenuOption } from "naive-ui";
import {
  getUserInfoRouteTitle,
  resolveNavigationMode,
} from "~/utils/mobile-nav";

const router = useRouter();
const route = useRoute();

const pageTitle = computed(() => getUserInfoRouteTitle(route));

const options: MenuOption[] = [
  {
    label: "修改头像",
    key: "/user/info/avatar",
  },
  {
    label: "修改用户名",
    key: "/user/info/name",
  },
  {
    label: "邮箱管理",
    key: "/user/info/email",
  },
  {
    label: "修改密码",
    key: "/user/info/password",
  },
];

const handlSelect = (key: string, item: MenuOption) => {
  const target = { path: key };
  if (resolveNavigationMode(route, target) === "replace") {
    router.replace(target);
  } else {
    router.push(target);
  }
};
</script>
