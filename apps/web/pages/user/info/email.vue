<template>
  <div>
    <NH2>邮箱管理</NH2>

    <div class="mt-5 space-y-6">
      <section>
        <div
          class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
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
          </div>
          <NButton
            v-if="!verified"
            secondary
            :disabled="!mailStatus.mailEnabled"
            class="shrink-0"
            @click="openVerify"
          >
            验证邮箱
          </NButton>
        </div>
      </section>

      <NAlert
        v-if="!mailStatus.mailEnabled"
        type="warning"
        :bordered="false"
        class="!rounded-xl"
      >
        管理员尚未开启邮件服务，暂时无法验证或换绑邮箱。当前邮箱仍可正常用于账号密码登录。
      </NAlert>

      <NDivider class="!my-0" />

      <section>
        <div class="text-sm font-medium">换绑邮箱</div>
        <div class="mt-1 text-xs leading-relaxed text-gray-400">
          {{
            verified
              ? "当前邮箱已验证：先接收当前邮箱的确认码，再验证新邮箱。"
              : "当前邮箱未验证：输入登录密码后，我们会给新邮箱发送验证码。"
          }}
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
              />
            </NFormItem>
            <NButton
              secondary
              type="primary"
              class="w-full sm:w-auto"
              :loading="changeSending"
              :disabled="!mailStatus.mailEnabled"
              @click="requestChange"
            >
              {{ verified ? "下一步：验证当前邮箱" : "发送验证码到新邮箱" }}
            </NButton>
          </template>

          <template v-else-if="changeStep === 'verify_old'">
            <NAlert type="info" :bordered="false" class="!rounded-xl">
              验证码已发送到当前邮箱 {{ email }}，请输入邮件里的 6 位数字。
            </NAlert>
            <NFormItem show-require-mark label="当前邮箱验证码" class="mt-4">
              <NInput
                :value="changeCode"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="6 位数字验证码"
                @update:value="onChangeCodeInput"
              />
            </NFormItem>
            <NFlex :justify="'end'" :wrap="true">
              <NButton secondary class="w-full sm:w-auto" @click="resetChange">
                取消
              </NButton>
              <NButton
                secondary
                type="primary"
                class="w-full sm:w-auto"
                :loading="changeSending"
                @click="confirmOldEmail"
              >
                验证并发送新邮箱验证码
              </NButton>
            </NFlex>
          </template>

          <template v-else>
            <NAlert type="info" :bordered="false" class="!rounded-xl">
              验证码已发送到新邮箱 {{ changeTarget }}，请输入邮件里的 6 位数字完成换绑。
            </NAlert>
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
            <NFlex :justify="'end'" :wrap="true">
              <NButton secondary class="w-full sm:w-auto" @click="resetChange">
                取消
              </NButton>
              <NButton
                secondary
                type="primary"
                class="w-full sm:w-auto"
                :loading="changeConfirming"
                @click="confirmChange"
              >
                确认换绑
              </NButton>
            </NFlex>
          </template>
        </NForm>
      </section>

      <NAlert type="info" :bordered="false" class="!rounded-xl">
        换绑后新邮箱即可用于邮箱验证码登录与找回密码，原邮箱不再接收本站邮件。换绑不会退出其它设备的登录。
      </NAlert>
    </div>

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

const changeStep = ref<"idle" | "verify_old" | "verify_new">("idle");
const changeTarget = ref("");
const changePassword = ref("");
const changeCode = ref("");
const changeSending = ref(false);
const changeConfirming = ref(false);

const email = computed(() => userStore.userInfo?.email ?? "");
const verified = computed(() => userStore.userInfo?.email_verified === 1);

onMounted(async () => {
  await Promise.all([
    userStore.getUserInfo(),
    mailStatus.loadMailStatus(),
  ]);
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

function resetChange() {
  changeStep.value = "idle";
  changeTarget.value = "";
  changePassword.value = "";
  changeCode.value = "";
  changeCountdown.stop();
}

async function requestChange() {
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
  if (changeCountdown.seconds > 0) return;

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
      resetChange();
      await userStore.getUserInfo();
    }
  } catch (error) {
    showRequestError(error);
  } finally {
    changeConfirming.value = false;
  }
}
</script>
