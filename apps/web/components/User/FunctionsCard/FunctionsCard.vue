<template>
  <div class="grid grid-cols-3 gap-2.5 sm:grid-cols-6 sm:gap-3">
    <!-- 个人设置 -->
    <UserFunctionsCardBigButton @click="router.push('/user/info/avatar')">
      <template #icon="iconProps">
        <Icon name="material-symbols:account-box" :size="iconProps.size" />
      </template>
      <template #name>个人信息</template>
    </UserFunctionsCardBigButton>
    <!-- 邀请好友 -->
    <UserFunctionsCardBigButton @click="router.push('/user/invite')">
      <template #icon="iconProps">
        <Icon name="fluent:gift-24-regular" :size="iconProps.size" />
      </template>
      <template #name>邀请好友</template>
    </UserFunctionsCardBigButton>
    <!-- VideoTogether -->
    <UserFunctionsCardBigButton
      :active="videoTogetherEnabled"
      @click="showVideoTogether = true"
    >
      <template #icon="iconProps">
        <Icon name="material-symbols:group" :size="iconProps.size" />
      </template>
      <template #name>VideoTogether</template>
    </UserFunctionsCardBigButton>
    <!-- 帮助 -->
    <UserFunctionsCardBigButton @click="router.push('/help')">
      <template #icon="iconProps">
        <Icon
          name="material-symbols:library-books-outline"
          :size="iconProps.size"
        />
      </template>
      <template #name>使用帮助</template>
    </UserFunctionsCardBigButton>
    <!-- 深色模式 -->
    <UserFunctionsCardBigButton @click="showDarkModeModel = true">
      <template #icon="iconProps">
        <Icon
          name="material-symbols:dark-mode-outline"
          :size="iconProps.size"
        />
      </template>
      <template #name>深色模式</template>
    </UserFunctionsCardBigButton>
    <!-- 更新日志 -->
    <UserFunctionsCardBigButton @click="router.push('/about/update')">
      <template #icon="iconProps">
        <Icon name="material-symbols:history" :size="iconProps.size" />
      </template>
      <template #name>更新日志</template>
    </UserFunctionsCardBigButton>

    <UserFunctionsCardDarkModeModel v-model:show="showDarkModeModel" />
    <VideoTogetherMenu v-model:show="showVideoTogether" />
  </div>
</template>

<script setup>
import { useStorage } from "@vueuse/core";

const showDarkModeModel = ref(false);
const showVideoTogether = ref(false);
const videoTogetherEnabled = useStorage("enableVideoTogether", false);

const router = useRouter();
</script>
