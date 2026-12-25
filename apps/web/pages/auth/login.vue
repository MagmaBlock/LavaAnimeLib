<template>
  <NCard>
    <NH2>
      欢迎回来！
      <NH3>
        {{
          mailStatus.mailEnabled
            ? "使用账号密码或邮箱验证码登录"
            : "使用邮箱 / 用户名登录"
        }}
      </NH3>
    </NH2>
    <div class="h-4"></div>

    <div @keyup.enter="submit">
      <NTabs v-if="mailStatus.mailEnabled" v-model:value="mode" type="segment">
        <NTabPane name="password" tab="账号密码">
          <NForm>
            <NFormItem show-require-mark label="邮箱 / 用户名">
              <NInput
                v-model:value="account"
                type="text"
                placeholder="邮箱 / 用户名"
              />
            </NFormItem>
            <NFormItem show-require-mark label="密码">
              <NInput
                v-model:value="password"
                type="password"
                placeholder="密码"
              />
            </NFormItem>
          </NForm>
          <div class="flex justify-end">
            <NuxtLink
              :to="{
                path: '/auth/forgot-password',
                query: account ? { email: account } : {},
              }"
              class="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              忘记密码？
            </NuxtLink>
          </div>
        </NTabPane>

        <NTabPane name="email" tab="邮箱验证码">
          <NForm>
            <NFormItem show-require-mark label="邮箱">
              <NInput
                v-model:value="email"
                type="text"
                placeholder="注册邮箱"
              />
            </NFormItem>
            <NFormItem show-require-mark label="验证码">
              <NInputGroup>
                <NInput
                  :value="code"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength="6"
                  placeholder="6 位数字验证码"
                  @update:value="onCodeInput"
                />
                <NButton
                  secondary
                  :loading="sendingCode"
                  :disabled="countdown.seconds > 0"
                  @click="sendLoginCode"
                >
                  {{
                    countdown.seconds > 0
                      ? `${countdown.seconds}s 后重发`
                      : "发送验证码"
                  }}
                </NButton>
              </NInputGroup>
            </NFormItem>
          </NForm>
          <div class="text-xs leading-relaxed text-gray-400">
            验证码 10 分钟内有效。首次使用验证码登录会自动完成邮箱验证。
          </div>
        </NTabPane>
      </NTabs>

      <NForm v-else>
        <NFormItem show-require-mark label="邮箱 / 用户名">
          <NInput
            v-model:value="account"
            type="text"
            placeholder="邮箱 / 用户名"
          />
        </NFormItem>
        <NFormItem show-require-mark label="密码">
          <NInput v-model:value="password" type="password" placeholder="密码" />
        </NFormItem>
      </NForm>
    </div>

    <template #action>
      <NuxtLink to="/auth/register" class="float-left">
        <NButton secondary> 去注册 </NButton>
      </NuxtLink>
      <NButton
        secondary
        type="primary"
        :loading="submitting"
        class="float-right"
        @click="submit"
      >
        登录
      </NButton>
    </template>
  </NCard>
</template>

<script setup lang="ts">
definePageMeta({
  layout: "auth",
});

useHead({ title: "登录" });

import { AxiosError } from "axios";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const mailStatus = useMailStatus();
const countdown = useResendCountdown();

const mode = ref<"password" | "email">("password");
const initialEmail =
  typeof route.query.email === "string" ? route.query.email : "";
const account = ref(initialEmail);
const password = ref("");
const email = ref(initialEmail);
const code = ref("");
const submitting = ref(false);
const sendingCode = ref(false);

onMounted(() => {
  void mailStatus.loadMailStatus();
});

function onCodeInput(value: string) {
  code.value = value.replace(/\D/g, "").slice(0, 6);
}

function resolveRedirectTarget() {
  const raw = route.query.redirect;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/auth/")
  ) {
    return value;
  }
  return "/user";
}

function saveSession(token: { value: string; expirationTime: string }) {
  localStorage.setItem("token", JSON.stringify(token));
  router.replace({ path: resolveRedirectTarget() });
}

function showRequestError(error: unknown) {
  if (error instanceof AxiosError) {
    const msg = error.response?.data?.message;
    if (msg) message.error(msg);
  }
}

async function sendLoginCode() {
  if (!email.value) {
    message.warning("请先填写邮箱");
    return;
  }

  sendingCode.value = true;
  try {
    const result = await api.post("/v2/user/email-code/send", {
      email: email.value,
      purpose: "login",
    });
    if (result.data.code === 200) {
      message.success(result.data.message);
      countdown.start(result.data.data?.retryAfter ?? 60);
    }
  } catch (error) {
    if (error instanceof AxiosError) {
      const retryAfter = error.response?.data?.data?.retryAfter;
      if (typeof retryAfter === "number") countdown.start(retryAfter);
    }
    showRequestError(error);
  } finally {
    sendingCode.value = false;
  }
}

async function passwordLogin() {
  if (!account.value || !password.value) {
    message.warning("缺少参数, 请补全参数再提交");
    return;
  }

  submitting.value = true;
  try {
    const result = await api.post("/v2/user/login", {
      account: account.value,
      password: password.value,
    });
    if (result.data.code == 200) {
      message.success(result.data.message);
      saveSession(result.data.data.token);
    }
  } catch (error) {
    showRequestError(error);
  } finally {
    submitting.value = false;
  }
}

async function emailLogin() {
  if (!email.value || !code.value) {
    message.warning("请填写邮箱与验证码");
    return;
  }

  submitting.value = true;
  try {
    const result = await api.post("/v2/user/email-login", {
      email: email.value,
      code: code.value,
    });
    if (result.data.code == 200) {
      message.success(result.data.message);
      saveSession(result.data.data.token);
    }
  } catch (error) {
    showRequestError(error);
  } finally {
    submitting.value = false;
  }
}

function submit() {
  if (mode.value === "email" && mailStatus.mailEnabled) {
    return emailLogin();
  }
  return passwordLogin();
}
</script>
