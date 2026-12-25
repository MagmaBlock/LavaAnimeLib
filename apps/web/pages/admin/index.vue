<template>
  <div>
    <div class="mb-6 px-3">
      <div class="text-sm text-gray-500 dark:text-gray-400">概览</div>
    </div>

    <NCard :bordered="false" class="mb-4">
      <div class="flex flex-wrap items-center gap-3">
        <div
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-blue-50 dark:bg-blue-900/30"
        >
          <Icon
            icon="fluent:eye-24-regular"
            class="text-blue-600 dark:text-blue-400"
            width="22"
            height="22"
          />
        </div>
        <div>
          <div class="flex items-baseline gap-2">
            <span class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ onlineSummary?.total ?? '—' }}
            </span>
            <span class="text-sm text-gray-500 dark:text-gray-400">人在线</span>
          </div>
          <div class="text-xs text-gray-400">
            登录 {{ onlineSummary?.users ?? 0 }} · 游客 {{ onlineSummary?.guests ?? 0 }} · 播放中
            {{ onlineSummary?.playing ?? 0 }}
          </div>
        </div>
        <div class="ml-auto flex flex-wrap items-center gap-3">
          <span class="text-xs text-gray-400">24h 峰值 {{ onlinePeakText }}</span>
          <NButton secondary @click="goAdminPage('admin-online')">
            查看实时在线
          </NButton>
        </div>
      </div>
    </NCard>

    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      <NCard :bordered="false">
        <NSpace align="center" :wrap="false">
          <div
            class="w-11 h-11 rounded-control bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center shrink-0"
          >
            <Icon
              icon="fluent:people-24-regular"
              class="text-blue-600 dark:text-blue-400"
              width="22"
              height="22"
            />
          </div>
          <div>
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ statsLoading ? '...' : stats.userCount }}
            </div>
            <div class="text-sm text-gray-500 dark:text-gray-400">注册用户</div>
          </div>
        </NSpace>
      </NCard>

      <NCard :bordered="false">
        <NSpace align="center" :wrap="false">
          <div
            class="w-11 h-11 rounded-control bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center shrink-0"
          >
            <Icon
              icon="fluent:collections-24-regular"
              class="text-emerald-600 dark:text-emerald-400"
              width="22"
              height="22"
            />
          </div>
          <div>
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ statsLoading ? '...' : stats.animeCount }}
            </div>
            <div class="text-sm text-gray-500 dark:text-gray-400">番剧条目</div>
          </div>
        </NSpace>
      </NCard>

      <NCard :bordered="false">
        <NSpace align="center" :wrap="false">
          <div
            class="w-11 h-11 rounded-control bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center shrink-0"
          >
            <Icon
              icon="fluent:key-24-regular"
              class="text-amber-600 dark:text-amber-400"
              width="22"
              height="22"
            />
          </div>
          <div>
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ statsLoading ? '...' : stats.validInviteCodeCount }}
            </div>
            <div class="text-sm text-gray-500 dark:text-gray-400">有效邀请码</div>
          </div>
        </NSpace>
      </NCard>

      <NCard :bordered="false">
        <NSpace align="center" :wrap="false">
          <div
            class="w-11 h-11 rounded-control bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center shrink-0"
          >
            <Icon
              icon="fluent:eye-24-regular"
              class="text-violet-600 dark:text-violet-400"
              width="22"
              height="22"
            />
          </div>
          <div>
            <div class="text-2xl font-bold text-gray-800 dark:text-gray-200">
              {{ statsLoading ? '...' : stats.weekViewCount }}
            </div>
            <div class="text-sm text-gray-500 dark:text-gray-400">7 日观看</div>
          </div>
        </NSpace>
      </NCard>
    </div>

    <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 mt-4">
      <NCard title="快捷操作" :bordered="false">
        <div class="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
          <NButton secondary @click="goAdminPage('admin-header')" class="!justify-start" size="large">
            <template #icon>
              <Icon icon="fluent:image-24-regular" width="18" height="18" />
            </template>
            管理主页头图
          </NButton>
          <NButton secondary @click="goAdminPage('admin-index-activity')" class="!justify-start" size="large">
            <template #icon>
              <Icon icon="fluent:megaphone-loud-24-regular" width="18" height="18" />
            </template>
            管理索引页活动
          </NButton>
          <NButton secondary @click="goAdminPage('admin-invite')" class="!justify-start" size="large">
            <template #icon>
              <Icon icon="fluent:key-24-regular" width="18" height="18" />
            </template>
            管理邀请码
          </NButton>
          <NButton secondary @click="goAdminPage('admin-drive')" class="!justify-start" size="large">
            <template #icon>
              <Icon icon="fluent:server-24-regular" width="18" height="18" />
            </template>
            管理存储节点
          </NButton>
          <NButton secondary @click="goAdminPage('admin-file-index')" class="!justify-start" size="large">
            <template #icon>
              <Icon icon="fluent:folder-search-24-regular" width="18" height="18" />
            </template>
            管理文件索引
          </NButton>
          <NButton secondary @click="router.push({ name: 'index' })" tag="a" target="_blank" class="!justify-start" size="large">
            <template #icon>
              <Icon icon="fluent:open-24-regular" width="18" height="18" />
            </template>
            打开网站首页
          </NButton>
        </div>
      </NCard>

      <NCard title="管理员信息" :bordered="false">
        <NSpin :show="!userInfo.id">
          <div v-if="userInfo.id" class="space-y-3">
            <div class="flex items-center gap-3">
              <NAvatar
                :src="userInfo.data?.avatar?.url || '/Transparent_Akkarin.jpg'"
                round
                size="large"
              />
              <div>
                <div class="font-semibold text-gray-800 dark:text-gray-200">
                  {{ userInfo.name || userInfo.email }}
                </div>
                <div class="text-sm text-gray-500 dark:text-gray-400">
                  {{ userInfo.email }}
                </div>
              </div>
              <NTag type="success" size="small" round class="ml-auto">管理员</NTag>
            </div>
            <NDivider class="!my-2" />
            <div class="text-sm text-gray-500 dark:text-gray-400">
              注册时间：
              {{ userInfo.create_time ? dayjs(userInfo.create_time).format('YYYY-MM-DD HH:mm') : '-' }}
            </div>
            <div class="text-sm text-gray-500 dark:text-gray-400">
              用户 ID：{{ userInfo.id }}
            </div>
          </div>
        </NSpin>
      </NCard>
    </div>

  </div>
</template>

<script lang="ts" setup>
import { Icon } from "@iconify/vue";
import dayjs from "dayjs";
import { NButton } from "naive-ui";
import { resolveNavigationMode } from "~/utils/mobile-nav";

definePageMeta({
  layout: "admin",
});

useHead({ title: "管理员仪表盘" });

const router = useRouter();
const route = useRoute();
const userStore = useUser();

/** 后台内快捷入口互切统一用 replace，离开后台仍保留进入前的主站历史 */
function goAdminPage(name: string) {
  const target = { name, path: "" };
  if (resolveNavigationMode(route, target) === "replace") {
    router.replace(target);
  } else {
    router.push(target);
  }
}

const userInfo = computed(() => (userStore.userInfo as Record<string, any>) || {});

const stats = ref({ userCount: 0, animeCount: 0, validInviteCodeCount: 0, weekViewCount: 0 });
const statsLoading = ref(true);

const onlinePresence = useAdminPresence({ users: false, history: false, intervalMs: 15_000 });
const onlineSummary = onlinePresence.summary;
const onlinePeakText = computed(() => {
  const peak = onlineSummary.value?.peak24h;
  return peak ? `${peak.total} 人` : "暂无";
});

onMounted(async () => {
  await Promise.allSettled([loadUserInfo(), loadStats()]);
});

async function loadUserInfo() {
  await userStore.getUserInfo();
}

async function loadStats() {
  statsLoading.value = true;
  try {
    const result = await api.get("/v2/admin/stats");
    if (result.data?.code === 200) {
      stats.value = result.data.data;
    }
  } catch (error) {
    console.error("加载统计数据失败", error);
  } finally {
    statsLoading.value = false;
  }
}
</script>
