<template>
  <NCard :bordered="false">
    <NH2> 注册新账户 </NH2>
    <NForm>
      <NFormItem show-require-mark label="邮箱">
        <NInput v-model:value="email" type="text" placeholder="邮箱" />
      </NFormItem>
      <NFormItem show-require-mark label="用户名">
        <NInput v-model:value="name" type="text" placeholder="用户名" />
      </NFormItem>
      <NFormItem show-require-mark label="密码">
        <NInput v-model:value="password" type="password" placeholder="密码" />
      </NFormItem>
      <NFormItem show-require-mark label="邀请码">
        <div class="w-full">
          <NInput
            v-model:value="inviteCode"
            type="text"
            placeholder="邀请码 (必填)"
            clearable
            @blur="onInviteBlur"
          />
          <div
            v-if="autoFilled"
            class="mt-1 text-xs text-gray-400"
          >
            已根据邀请链接自动填入邀请码，可直接注册
          </div>
          <div
            v-if="previewLoading"
            class="mt-2 text-xs text-gray-400"
          >
            正在验证邀请码…
          </div>
          <template v-else-if="preview">
            <div
              v-if="preview.valid && preview.source === 'admin'"
              class="mt-2 flex items-center gap-2.5 rounded-control surface-raised px-3 py-2 text-xs text-gray-500 dark:bg-zinc-800 dark:text-zinc-400"
            >
              <Icon
                name="fluent:shield-checkmark-24-regular"
                width="18"
                height="18"
                class="shrink-0 text-blue-500 dark:text-blue-400"
              />
              <span class="min-w-0 break-words leading-relaxed">
                <strong class="font-medium text-gray-700 dark:text-zinc-200"
                  >系统邀请码</strong
                >
                · 由熔岩番剧库管理员签发
              </span>
            </div>
            <div
              v-else-if="preview.valid && preview.source === 'user'"
              class="mt-2 flex items-center gap-2.5 rounded-control surface-raised px-3 py-2 dark:bg-zinc-800"
            >
              <NAvatar
                round
                :size="32"
                class="shrink-0"
                :src="preview.inviter?.avatarUrl || '/Transparent_Akkarin.jpg'"
              />
              <div class="min-w-0 text-xs leading-relaxed">
                <span
                  class="font-medium text-gray-700 dark:text-zinc-200"
                  >{{ preview.inviter?.maskedName || "神秘好友" }}</span
                >
                <span class="text-gray-500 dark:text-gray-400">
                  邀请你加入熔岩番剧库</span
                >
              </div>
            </div>
            <div
              v-else-if="!preview.valid"
              class="mt-2 text-xs text-orange-500"
            >
              邀请码无效、已使用或已失效
            </div>
          </template>
          <div v-if="previewError" class="mt-2 text-xs text-gray-400">
            {{ previewError }}
          </div>
        </div>
      </NFormItem>
    </NForm>
    <template #action>
      <NuxtLink to="/auth/login" class="float-left">
        <NButton secondary> 去登录 </NButton>
      </NuxtLink>
      <NButton secondary type="primary" @click="register" class="float-right">
        注册
      </NButton>
    </template>
  </NCard>
</template>

<script setup lang="ts">
import { AxiosError } from "axios";
import type { InvitePreviewResult } from "@lavaanime/shared";

definePageMeta({
  layout: "auth",
});

useHead({ title: "注册" });

const route = useRoute();
const email = ref("");
const password = ref("");
const name = ref("");
const inviteCode = ref("");
const autoFilled = ref(false);

const preview = ref<InvitePreviewResult | null>(null);
const previewLoading = ref(false);
const previewError = ref("");
let previewSeq = 0;
let previewTimer: ReturnType<typeof setTimeout> | null = null;

const message = useMessage();
const router = useRouter();

function readInviteQuery(): string {
  const raw = route.query.invite;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim() : "";
}

async function fetchPreview(rawCode: string) {
  const code = rawCode.trim();
  const seq = ++previewSeq;
  if (!code) {
    preview.value = null;
    previewLoading.value = false;
    previewError.value = "";
    return;
  }
  previewLoading.value = true;
  previewError.value = "";
  try {
    const result = await api.get("/v2/user/invite/preview", {
      params: { code },
      noCatch: true,
    });
    if (seq !== previewSeq) return;
    if (result.data?.code === 200) {
      preview.value = result.data.data as InvitePreviewResult;
    }
  } catch (error) {
    if (seq !== previewSeq) return;
    preview.value = null;
    if (error instanceof AxiosError && error.response?.status === 429) {
      previewError.value = "查询过于频繁，请稍后再试";
    }
  } finally {
    if (seq === previewSeq) previewLoading.value = false;
  }
}

function onInviteBlur() {
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (inviteCode.value.trim()) {
    void fetchPreview(inviteCode.value);
  }
}

const initialInvite = readInviteQuery();
if (initialInvite) {
  inviteCode.value = initialInvite;
  autoFilled.value = true;
}

watch(inviteCode, (value) => {
  previewError.value = "";
  if (value.trim() !== initialInvite) {
    autoFilled.value = false;
  }
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (!value.trim()) {
    previewSeq += 1;
    preview.value = null;
    previewLoading.value = false;
    return;
  }
  previewTimer = setTimeout(() => {
    previewTimer = null;
    void fetchPreview(value);
  }, 400);
});

onMounted(() => {
  if (initialInvite) {
    void fetchPreview(initialInvite);
  }
});

onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer);
});

const register = async () => {
  try {
    if (!email.value || !password.value || !name.value || !inviteCode.value) {
      message.warning("缺少参数, 请补全参数再提交");
      return;
    }

    let regResult = await api.post("/v2/user/register", {
      email: email.value,
      password: password.value,
      name: name.value,
      inviteCode: inviteCode.value,
    });
    if (regResult.data.code == 200) {
      // 成功注册
      message.success(regResult.data.message);
      // 开始尝试登录
      let loginResult = await api.post("/v2/user/login", {
        account: email.value,
        password: password.value,
      });
      if (loginResult.data.code == 200) {
        // 成功登录
        message.success(loginResult.data.message);
        let token = loginResult.data.data.token;
        localStorage.setItem("token", JSON.stringify(token));
        router.push({ path: "/user" });
      } else {
        // 注册成功但是登录失败？
        router.push({ path: "/auth/login" });
        message.error("注册成功但是登录失败？不管了，先把你传送到登录页");
      }
    }
  } catch (error) {
    // 失败
  }
};
</script>
