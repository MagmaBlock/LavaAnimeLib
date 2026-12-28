<template>
  <div class="app-viewport mx-auto flex max-w-[2560px]">
    <NavBar class="app-viewport fixed z-50" />
    <div class="app-viewport flex w-full lg:pl-[84px]">
      <NLayout has-sider class="admin-layout-shell h-full w-full">
        <!-- 桌面常驻侧边栏：仅 >=1280px（xl+）启用 240px 常驻；1024–1279px 改抽屉模式，让内容区宽达 876px -->
        <NLayoutSider
          v-if="!isCompact && canAccessAdmin"
          collapse-mode="transform"
          :collapsed-width="0"
          :width="240"
          show-trigger="bar"
          class="z-40"
        >
          <AdminSidebar />
        </NLayoutSider>

        <!-- 窄屏全宽抽屉（<1280px：手机与 1024–1279 小笔记本共用） -->
        <NDrawer
          v-if="isCompact && canAccessAdmin"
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
          <!-- 唯一主滚动容器：顶栏置于滚动内容内吸顶透明渐变，滚动内容真实从顶栏背后穿过 -->
          <NScrollbar
            ref="scrollbarRef"
            class="app-scroll-viewport app-viewport w-full"
          >
            <ContainerPage
              width="admin"
              :title="adminPageTitle"
              :show-back="false"
            >
              <template #trailing>
                <button
                  type="button"
                  class="glass-circle-btn grid h-10 w-10 place-items-center rounded-pill xl:hidden"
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

              <div
                v-if="checkingAdminAccess"
                class="grid h-[60vh] place-items-center"
              >
                <NSpin size="large" />
              </div>
              <NuxtPage v-else-if="canAccessAdmin" />
            </ContainerPage>
          </NScrollbar>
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

const scrollbarRef = ref<{ scrollTo: (...args: any[]) => void } | null>(null);
// 侧栏断点提升至 xl(1280px)：<1280 走抽屉模式（含手机与 1024–1279 小笔记本），>=1280 侧栏常驻
const isCompact = ref(typeof window !== "undefined" ? window.innerWidth < 1280 : false);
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

// 页面主滚动容器为 NScrollbar 而非 window，后台子页互切（同 layout）时回顶
watch(
  () => route.path,
  () => {
    scrollbarRef.value?.scrollTo({ top: 0 });
    drawerOpen.value = false;
  },
  { flush: "post" },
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
  isCompact.value = window.innerWidth < 1280;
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

<style scoped>
/* NLayout / NLayoutContent / NLayoutSider 默认会生成自带 overflow-y:auto 的原生滚动壳；锁定为不可滚动，
   让主内容区只保留唯一一套 NScrollbar 滚动，侧栏菜单的滚动由 AdminSidebar 内部自行承接。 */
.admin-layout-shell :deep(.n-layout-scroll-container),
.admin-layout-shell :deep(.n-layout-sider-scroll-container) {
  overflow: hidden !important;
  overscroll-behavior: none;
}
</style>