<template>
  <div>
    <NH2>邮箱管理</NH2>

    <section class="mt-5">
      <div class="text-xs text-gray-400">当前邮箱</div>
      <div class="mt-1 flex flex-wrap items-center gap-2">
        <span class="break-all text-base font-medium">
          {{ email || "未设置" }}
        </span>
        <NTag
          :type="verified ? 'success' : 'warning'"
          size="small"
          :bordered="false"
        >
          {{ verified ? "已验证" : "未验证" }}
        </NTag>
      </div>
      <p class="mt-3 max-w-xl text-xs leading-relaxed text-gray-400">
        {{
          verified
            ? "该邮箱已验证，可用于邮箱验证码登录与找回密码。"
            : "该邮箱尚未验证，验证后即可用于邮箱验证码登录与找回密码。"
        }}
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <NButton
          v-if="!verified"
          secondary
          type="primary"
          :disabled="!mailStatus.mailEnabled"
          @click="openVerify"
        >
          验证邮箱
        </NButton>
        <NButton
          secondary
          :type="verified ? 'primary' : 'default'"
          :disabled="!mailStatus.mailEnabled"
          @click="openChange"
        >
          换绑邮箱
        </NButton>
      </div>
    </section>

    <NAlert
      v-if="!mailStatus.mailEnabled"
      type="warning"
      :bordered="false"
      class="mt-5 !rounded-xl"
    >
      管理员尚未开启邮件服务，暂时无法验证或换绑邮箱。当前邮箱仍可正常用于账号密码登录。
    </NAlert>

    <!-- 验证当前邮箱 -->
    <NModal v-model:show="verifyModal">
      <NCard
        :bordered="false"
        title="验证当前邮箱"
        class="w-[calc(100vw-32px)] max-w-[420px]"
      >
        <div class="text-sm text-gray-500">
          验证码已发送到 {{ email }}，10 分钟内有效。
        </div>
        <NInput
          :value="verifyCode"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          placeholder="6 位数字验证码"
          class="mt-4"
          @update:value="onVerifyCodeInput"
        />
        <template #footer>
          <div class="flex flex-wrap justify-end gap-2">
            <NButton secondary @click="verifyModal = false"> 取消 </NButton>
            <NButton
              secondary
              :loading="verifySending"
              :disabled="verifyCountdown.seconds > 0"
              @click="sendVerifyCode"
            >
              {{
                verifyCountdown.seconds > 0
                  ? `${verifyCountdown.seconds}s 后重发`
                  : "重新发送"
              }}
            </NButton>
            <NButton
              secondary
              type="primary"
              :loading="verifyConfirming"
              @click="confirmVerify"
            >
              验证
            </NButton>
          </div>
        </template>
      </NCard>
    </NModal>

    <!-- 换绑邮箱 -->
    <NModal
      v-model:show="changeModal"
      :mask-closable="!changeBusy"
      :close-on-esc="!changeBusy"
      @after-leave="resetChangeForm"
    >
      <NCard
        :bordered="false"
        title="换绑邮箱"
        class="w-[calc(100vw-32px)] max-w-[480px]"
      >
        <div class="flex flex-wrap items-center gap-2 text-xs text-gray-400">
          <span>当前邮箱</span>
          <span class="break-all text-gray-500">{{ email }}</span>
        </div>

        <div class="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span
            v-for="(step, index) in changeSteps"
            :key="step.key"
            class="rounded-full px-2 py-0.5 transition-colors"
            :class="
              index === activeChangeStep
                ? 'bg-white font-medium text-gray-700 dark:bg-zinc-700 dark:text-zinc-100'
                : 'text-gray-400'
            "
          >
            {{ index + 1 }}. {{ step.label }}
          </span>
        </div>

        <NForm class="mt-4" label-placement="top">
          <template v-if="changeStep === 'idle'">
            <NFormItem v-if="!verified" show-require-mark label="当前登录密码">
              <NInput
                v-model:value="changePassword"
                type="password"
                placeholder="用于确认是本人操作"
              />
            </NFormItem>
            <NFormItem show-require-mark label="新邮箱">
              <NInput
                v-model:value="changeTarget"
                type="text"
                placeholder="换绑后用于接收验证码与找回密码"
                @keyup.enter="requestChange"
              />
            </NFormItem>
            <p class="text-xs leading-relaxed text-gray-400">
              换绑后新邮箱即可用于验证码登录与找回密码，原邮箱不再接收本站邮件。换绑不会退出其它设备的登录。
            </p>
          </template>

          <template v-else-if="changeStep === 'verify_old'">
            <div class="text-sm text-gray-500">
              验证码已发送到当前邮箱 {{ email }}，10 分钟内有效。
            </div>
            <NFormItem show-require-mark label="当前邮箱验证码" class="mt-4">
              <NInput
                :value="changeCode"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="6 位数字验证码"
                @update:value="onChangeCodeInput"
                @keyup.enter="confirmOldEmail"
              />
            </NFormItem>
          </template>

          <template v-else>
            <div class="text-sm text-gray-500">
              验证码已发送到新邮箱 {{ changeTarget }}，10 分钟内有效。
            </div>
            <NFormItem show-require-mark label="新邮箱验证码" class="mt-4">
              <NInputGroup>
                <NInput
                  :value="changeCode"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength="6"
                  placeholder="6 位数字验证码"
                  @update:value="onChangeCodeInput"
                  @keyup.enter="confirmChange"
                />
                <NButton
                  secondary
                  :loading="changeSending"
                  :disabled="changeCountdown.seconds > 0"
                  @click="resendNewCode"
                >
                  {{
                    changeCountdown.seconds > 0
                      ? `${changeCountdown.seconds}s 后重发`
                      : "重新发送"
                  }}
                </NButton>
              </NInputGroup>
            </NFormItem>
          </template>
        </NForm>

        <template #footer>
          <div class="flex flex-wrap justify-end gap-2">
            <NButton secondary :disabled="changeBusy" @click="changeModal = false">
              取消
            </NButton>
            <NButton
              v-if="changeStep === 'idle'"
              secondary
              type="primary"
              :loading="changeSending"
              @click="requestChange"
            >
              {{
                verified
                  ? "下一步：验证当前邮箱"
                  : "发送验证码到新邮箱"
              }}
            </NButton>
            <NButton
              v-else-if="changeStep === 'verify_old'"
              secondary
              type="primary"
              :loading="changeSending"
              @click="confirmOldEmail"
            >
              验证并发送新邮箱验证码
            </NButton>
            <NButton
              v-else
              secondary
              type="primary"
              :loading="changeConfirming"
              @click="confirmChange"
            >
              确认换绑
            </NButton>
          </div>
        </template>
      </NCard>
    </NModal>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: "user-info",
});

useHead({ title: "邮箱管理" });

import { AxiosError } from "axios";

const message = useMessage();
const userStore = useUser();
const mailStatus = useMailStatus();
const verifyCountdown = useResendCountdown();
const changeCountdown = useResendCountdown();

const verifyModal = ref(false);
const verifyCode = ref("");
const verifySending = ref(false);
const verifyConfirming = ref(false);

const changeModal = ref(false);
const changeStep = ref<"idle" | "verify_old" | "verify_new">("idle");
const changeTarget = ref("");
const changePassword = ref("");
const changeCode = ref("");
const changeSending = ref(false);
const changeConfirming = ref(false);

const email = computed(() => userStore.userInfo?.email ?? "");
const verified = computed(() => userStore.userInfo?.email_verified === 1);

const changeBusy = computed(
  () => changeSending.value || changeConfirming.value
);

/** 已验证用户走「旧邮箱确认 → 新邮箱确认」，未验证用户直接验证新邮箱。 */
const changeSteps = computed(() =>
  verified.value
    ? [
        { key: "verify_old", label: "验证当前邮箱" },
        { key: "verify_new", label: "验证新邮箱" },
      ]
    : [{ key: "verify_new", label: "验证新邮箱" }]
);

const activeChangeStep = computed(() => {
  const index = changeSteps.value.findIndex(
    (step) => step.key === changeStep.value
  );
  return index === -1 ? 0 : index;
});

onMounted(async () => {
  await Promise.all([userStore.getUserInfo(), mailStatus.loadMailStatus()]);
});

function onVerifyCodeInput(value: string) {
  verifyCode.value = value.replace(/\D/g, "").slice(0, 6);
}

function onChangeCodeInput(value: string) {
  changeCode.value = value.replace(/\D/g, "").slice(0, 6);
}

function handleRetryAfter(
  error: unknown,
  countdown: ReturnType<typeof useResendCountdown>
) {
  if (error instanceof AxiosError) {
    const retryAfter = error.response?.data?.data?.retryAfter;
    if (typeof retryAfter === "number") countdown.start(retryAfter);
  }
}

function showRequestError(error: unknown) {
  if (error instanceof AxiosError) {
    const msg = error.response?.data?.message;
    if (msg) message.error(msg);
  }
}

function openVerify() {
  verifyModal.value = true;
  verifyCode.value = "";
  void sendVerifyCode();
}

async function sendVerifyCode() {
  if (verifyCountdown.seconds > 0) return;

  verifySending.value = true;
  try {
    const result = await api.post("/v2/user/email/verify/send");
    if (result.data.code === 200) {
      message.success(result.data.message);
      verifyCountdown.start(result.data.data?.retryAfter ?? 60);
    }
  } catch (error) {
    handleRetryAfter(error, verifyCountdown);
    showRequestError(error);
  } finally {
    verifySending.value = false;
  }
}

async function confirmVerify() {
  if (!verifyCode.value) {
    message.warning("请输入验证码");
    return;
  }

  verifyConfirming.value = true;
  try {
    const result = await api.post("/v2/user/email/verify/confirm", {
      code: verifyCode.value,
    });
    if (result.data.code === 200) {
      message.success(result.data.message);
      verifyModal.value = false;
      await userStore.getUserInfo();
    }
  } catch (error) {
    showRequestError(error);
  } finally {
    verifyConfirming.value = false;
  }
}

function openChange() {
  resetChangeForm();
  changeModal.value = true;
}

/**
 * 只清空临时表单，不打断发送倒计时：
 * 关闭弹窗后再次打开仍受冷却约束，客户端与服务端 429 的 retryAfter 保持一致。
 */
function resetChangeForm() {
  changeStep.value = "idle";
  changeTarget.value = "";
  changePassword.value = "";
  changeCode.value = "";
}

async function requestChange() {
  if (changeBusy.value) return;
  if (!changeTarget.value) {
    message.warning("请填写新邮箱");
    return;
  }
  if (!verified.value && !changePassword.value) {
    message.warning("请输入当前登录密码");
    return;
  }

  changeSending.value = true;
  try {
    const result = await api.post("/v2/user/email/change/request", {
      targetEmail: changeTarget.value,
      ...(verified.value ? {} : { password: changePassword.value }),
    });
    if (result.data.code === 200) {
      const data = result.data.data;
      changeStep.value = data.step;
      changeCode.value = "";
      changeCountdown.start(data.retryAfter ?? 60);
      message.success(result.data.message);
    }
  } catch (error) {
    handleRetryAfter(error, changeCountdown);
    showRequestError(error);
  } finally {
    changeSending.value = false;
  }
}

async function confirmOldEmail() {
  if (changeBusy.value) return;
  if (!changeCode.value) {
    message.warning("请输入当前邮箱收到的验证码");
    return;
  }

  changeSending.value = true;
  try {
    const result = await api.post("/v2/user/email/change/verify-old", {
      targetEmail: changeTarget.value,
      code: changeCode.value,
    });
    if (result.data.code === 200) {
      changeStep.value = "verify_new";
      changeCode.value = "";
      changeCountdown.start(result.data.data?.retryAfter ?? 60);
      message.success(result.data.message);
    }
  } catch (error) {
    handleRetryAfter(error, changeCountdown);
    showRequestError(error);
  } finally {
    changeSending.value = false;
  }
}

async function resendNewCode() {
  if (changeCountdown.seconds > 0 || changeBusy.value) return;

  changeSending.value = true;
  try {
    const result = await api.post("/v2/user/email/change/resend", {
      targetEmail: changeTarget.value,
      ...(verified.value ? {} : { password: changePassword.value }),
    });
    if (result.data.code === 200) {
      changeCountdown.start(result.data.data?.retryAfter ?? 60);
      message.success(result.data.message);
    }
  } catch (error) {
    handleRetryAfter(error, changeCountdown);
    showRequestError(error);
  } finally {
    changeSending.value = false;
  }
}

async function confirmChange() {
  if (changeBusy.value) return;
  if (!changeCode.value) {
    message.warning("请输入新邮箱收到的验证码");
    return;
  }

  changeConfirming.value = true;
  try {
    const result = await api.post("/v2/user/email/change/confirm", {
      targetEmail: changeTarget.value,
      code: changeCode.value,
    });
    if (result.data.code === 200) {
      message.success(result.data.message);
      changeModal.value = false;
      resetChangeForm();
      await userStore.getUserInfo();
    }
  } catch (error) {
    showRequestError(error);
  } finally {
    changeConfirming.value = false;
  }
}
</script>
