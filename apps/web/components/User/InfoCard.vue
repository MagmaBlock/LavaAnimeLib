<template>
  <header class="min-w-0">
    <!-- 已登录的情况 -->
    <div v-if="userStore.userInfo?.id" class="flex min-w-0 items-center gap-3 sm:gap-4">
      <NAvatar
        class="shrink-0 cursor-pointer transition active:scale-95"
        round
        :size="68"
        :src="userStore.userInfo.data?.avatar?.url || '/Transparent_Akkarin.jpg'"
        @click="router.push({ path: '/user/info/avatar' })"
      />
      <div class="min-w-0 flex-1">
        <button
          type="button"
          class="block max-w-full truncate text-left text-base font-semibold leading-6 transition hover:text-blue-600 dark:hover:text-blue-400"
          @click="router.push({ path: '/user/info/name' })"
        >
          {{ userStore.userInfo.name }}
        </button>
        <button
          type="button"
          class="mt-0.5 block max-w-full truncate text-left text-xs text-gray-500 transition hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400"
          :title="userStore.userInfo.email"
          @click="router.push({ path: '/user/info/email' })"
        >
          {{ userStore.userInfo.email }}
        </button>
      </div>
      <NButton
        class="shrink-0"
        secondary
        size="small"
        @click="showLogoutConfirm = true"
      >
        <template #icon>
          <Icon name="material-symbols:exit-to-app" />
        </template>
        登出
      </NButton>
    </div>
    <!-- 未登录的情况 -->
    <div
      v-else
      class="flex min-w-0 cursor-pointer items-center gap-3 sm:gap-4"
      @click="router.push({ path: '/auth/login' })"
    >
      <NAvatar
        class="shrink-0"
        round
        :size="68"
        src="/Transparent_Akkarin.jpg"
      />
      <div class="min-w-0 flex-1">
        <div class="truncate text-base font-semibold">尚未登录</div>
        <div class="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
          登录发现更多精彩
        </div>
      </div>
      <NButton
        class="shrink-0"
        secondary
        size="small"
        type="primary"
        @click.stop="router.push({ path: '/auth/login' })"
      >
        登录 / 注册
      </NButton>
    </div>

    <!-- 登出确认 -->
    <NModal
      :show="showLogoutConfirm"
      class="select-none"
      @update:show="showLogoutConfirm = $event"
    >
      <div
        class="w-[min(90vw,360px)] rounded-2xl bg-white p-5 text-gray-800 dark:bg-[#18181c] dark:text-zinc-100"
        role="dialog"
        aria-modal="true"
      >
        <h3 class="text-base font-semibold">退出登录</h3>
        <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
          确定要登出吗？请选择登出范围。
        </p>
        <div class="mt-4 space-y-2">
          <button
            type="button"
            class="surface-control flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition active:scale-[0.98]"
            @click="logout(false)"
          >
            <Icon name="material-symbols:laptop-windows-outline" size="20" />
            <span class="min-w-0">
              <span class="block text-sm">在当前设备上登出</span>
              <span class="mt-0.5 block text-xs opacity-60">仅退出这台设备</span>
            </span>
          </button>
          <button
            type="button"
            class="surface-control flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition active:scale-[0.98]"
            @click="logout(true)"
          >
            <Icon name="material-symbols:devices-other" size="20" />
            <span class="min-w-0">
              <span class="block text-sm">在所有设备上登出</span>
              <span class="mt-0.5 block text-xs opacity-60">其他设备也会退出登录</span>
            </span>
          </button>
        </div>
        <div class="mt-4 flex justify-end">
          <NButton secondary size="small" @click="showLogoutConfirm = false">
            取消
          </NButton>
        </div>
      </div>
    </NModal>
  </header>
</template>

<script setup>
const router = useRouter();

const userStore = useUser();
userStore.getUserInfo();

const showLogoutConfirm = ref(false);

// 登出
async function logout(all = false) {
  let result = await api.post("/v2/user/logout", { all });
  if (result.data.code == 200) {
    $message.success(result.data.message);
    userStore.userInfo = {};
    showLogoutConfirm.value = false;
  }
}
</script>
