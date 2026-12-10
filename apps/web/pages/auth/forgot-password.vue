<template>
  <NCard>
    <NH2>
      找回密码
      <NH3>验证注册邮箱后即可重置密码</NH3>
    </NH2>
    <div class="h-4"></div>

    <NAlert
      v-if="!checkingStatus && !mailStatus.mailEnabled"
      type="warning"
      :bordered="false"
      class="mb-4 !rounded-xl"
    >
      站点尚未开启邮件服务，暂时无法通过邮箱重置密码。请联系管理员或使用账号密码登录。
    </NAlert>

    <template v-else>
      <NForm>
        <NFormItem show-require-mark label="注册邮箱">
          <NInput
            v-model:value="email"
            type="text"
            placeholder="注册时使用的邮箱"
            :disabled="step === 2"
          />
        </NFormItem>

        <template v-if="step === 1">
          <div class="text-xs leading-relaxed text-gray-400">
            我们会向该邮箱发送一封 6 位验证码邮件，有效期 10 分钟。
          </div>
        </template>

        <template v-else>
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
                :loading="sending"
                :disabled="countdown.seconds > 0"
                @click="sendCode"
              >
                {{
                  countdown.seconds > 0
                    ? `${countdown.seconds}s 后重发`
                    : "重新发送"
                }}
              </NButton>
            </NInputGroup>
          </NFormItem>

          <NFormItem show-require-mark label="新密码">
            <NInput
              v-model:value="password"
              type="password"
              placeholder="至少 7 位，且包含字母"
            />
          </NFormItem>

          <NFormItem show-require-mark label="确认新密码">
            <NInput
              v-model:value="confirmPassword"
              type="password"
              placeholder="再次输入新密码"
            />
          </NFormItem>
        </template>
      </NForm>

      <div v-if="step === 2" class="text-xs leading-relaxed text-gray-400">
        重置成功后会自动登录，并退出其它设备上的登录状态。
      </div>
    </template>

    <template #action>
      <NuxtLink to="/auth/login" class="float-left">
        <NButton secondary> 返回登录 </NButton>
      </NuxtLink>
      <NButton
        v-if="step === 1"
        secondary
        type="primary"
        :loading="sending"
        :disabled="!mailStatus.mailEnabled"
        class="float-right"
        @click="sendCode"
      >
        发送验证码
      </NButton>
      <NButton
        v-else
        secondary
        type="primary"
        :loading="submitting"
        class="float-right"
        @click="resetPassword"
      >
        重置密码
      </NButton>
    </template>
  </NCard>
</template>

<script setup lang="ts">
definePageMeta({
  layout: "auth",
});

useHead({ title: "找回密码" });

import { AxiosError } from "axios";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const mailStatus = useMailStatus();
const countdown = useResendCountdown();

const checkingStatus = ref(true);
const step = ref<1 | 2>(1);
const email = ref(
  typeof route.query.email === "string" ? route.query.email : ""
);
const code = ref("");
const password = ref("");
const confirmPassword = ref("");
const sending = ref(false);
const submitting = ref(false);

onMounted(async () => {
  await mailStatus.loadMailStatus(true);
  checkingStatus.value = false;
  if (!mailStatus.mailEnabled) {
    // 从历史记录直接进来时不要停留在死页面
    router.replace({
      path: "/auth/login",
      query: email.value ? { email: email.value } : {},
    });
  }
});

function onCodeInput(value: string) {
  code.value = value.replace(/\D/g, "").slice(0, 6);
}

function showRequestError(error: unknown) {
  if (error instanceof AxiosError) {
    const msg = error.response?.data?.message;
    if (msg) message.error(msg);
  }
}

async function sendCode() {
  if (!email.value) {
    message.warning("请先填写注册邮箱");
    return;
  }

  sending.value = true;
  try {
    const result = await api.post("/v2/user/password-reset/send", {
      email: email.value,
    });
    if (result.data.code === 200) {
      step.value = 2;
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
    sending.value = false;
  }
}

async function resetPassword() {
  if (!email.value || !code.value) {
    message.warning("请填写邮箱与验证码");
    return;
  }
  if (password.value !== confirmPassword.value) {
    message.warning("两次输入的新密码不一致");
    return;
  }

  submitting.value = true;
  try {
    const result = await api.post("/v2/user/password-reset/confirm", {
      email: email.value,
      code: code.value,
      password: password.value,
    });
    if (result.data.code === 200) {
      message.success(result.data.message);
      localStorage.setItem("token", JSON.stringify(result.data.data.token));
      router.push({ path: "/user" });
    }
  } catch (error) {
    showRequestError(error);
  } finally {
    submitting.value = false;
  }
}
</script>
