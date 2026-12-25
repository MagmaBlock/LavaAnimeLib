<template>
  <div class="flex max-w-[2560px] mx-auto">
    <NavBar class="fixed h-screen z-50" />
    <div class="lg:pl-[84px] w-full h-screen">
      <NLayout has-sider class="h-full">
        <!-- 桌面端侧边栏（保持原生滚动容器，让 AdminSidebar 的菜单区拿到确定高度） -->
        <NLayoutSider
          v-if="!isMobile && canAccessAdmin"
          collapse-mode="transform"
          :collapsed-width="0"
          :width="240"
          show-trigger="bar"
          class="z-40"
        >
          <AdminSidebar />
        </NLayoutSider>

        <!-- 移动端全宽抽屉 -->
        <NDrawer
          v-if="isMobile && canAccessAdmin"
          :show="drawerOpen"
          :width="'100%'"
          placement="left"
          class="full-bleed-drawer"
          :z-index="70"
          @update:show="drawerOpen = $event"
        >
          <AdminSidebar
            @navigate="drawerOpen = false"
            @close="drawerOpen = false"
          />
        </NDrawer>

        <NLayoutContent>
          <div class="flex h-full flex-col overflow-hidden">
            <NavBarTopNav
              v-if="canAccessAdmin && !checkingAdminAccess"
              :title="adminPageTitle"
              :fallback="route.name === 'admin' ? '/' : '/admin'"
              inner-class="px-4 md:px-6 lg:px-8"
              :sticky="false"
              class="shrink-0"
            >
              <template #trailing>
                <button
                  type="button"
                  class="glass-circle-btn grid h-10 w-10 place-items-center rounded-pill lg:hidden"
                  aria-label="打开后台菜单"
                  @click="drawerOpen = !drawerOpen"
                >
                  <Icon
                    icon="fluent:navigation-24-regular"
                    width="22"
                    height="22"
                  />
                </button>
              </template>
            </NavBarTopNav>
            <NScrollbar class="min-h-0 flex-1">
              <div class="mobile-pad-bottom-none px-4 pt-2 md:px-6 lg:p-8 lg:pt-3">
                <div
                  v-if="checkingAdminAccess"
                  class="grid h-[60vh] place-items-center"
                >
                  <NSpin size="large" />
                </div>
                <NuxtPage v-else-if="canAccessAdmin" />
              </div>
            </NScrollbar>
          </div>
        </NLayoutContent>
      </NLayout>
    </div>

    <BackgroundProvider />
  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import { useCloseWatcher } from "~/composables/useCloseWatcher";
import { getAdminRouteTitle } from "~/utils/mobile-nav";

const router = useRouter();
const route = useRoute();
const userStore = useUser();

const isMobile = ref(typeof window !== "undefined" ? window.innerWidth < 1024 : false);
const drawerOpen = ref(false);
const checkingAdminAccess = ref(true);
const canAccessAdmin = ref(false);

useCloseWatcher(
  () => drawerOpen.value,
  () => {
    drawerOpen.value = false;
  },
);

const adminPageTitle = computed(() => getAdminRouteTitle(route));

watch(
  () => route.path,
  () => {
    drawerOpen.value = false;
  },
);

type UserInfoLike = {
  id?: number | string;
  data?: {
    permission?: {
      admin?: boolean;
    };
  };
};

function updateLayout() {
  isMobile.value = window.innerWidth < 1024;
}

async function checkAdminAccess() {
  checkingAdminAccess.value = true;
  const userInfo = (await userStore.getUserInfo()) as UserInfoLike;

  if (!userInfo?.id) {
    canAccessAdmin.value = false;
    drawerOpen.value = false;
    await router.replace({
      path: "/auth/login",
      query: { redirect: route.fullPath },
    });
    checkingAdminAccess.value = false;
    return;
  }

  if (!userInfo.data?.permission?.admin) {
    canAccessAdmin.value = false;
    drawerOpen.value = false;
    window.$message?.error("没有管理员权限");
    await router.replace({ name: "user" });
    checkingAdminAccess.value = false;
    return;
  }

  canAccessAdmin.value = true;
  checkingAdminAccess.value = false;
}

onMounted(async () => {
  window.addEventListener("resize", updateLayout);
  await checkAdminAccess();
});

onUnmounted(() => {
  window.removeEventListener("resize", updateLayout);
});
</script>
