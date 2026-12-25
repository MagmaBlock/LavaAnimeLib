<template>
  <ContainerPageMobileFull>
    <template #head>
      <NavBarTopNav
        title="邀请好友"
        fallback="/user"
        inner-class="px-4 sm:px-6 md:px-8"
      />
    </template>

    <div
      class="mx-auto w-full max-w-4xl min-w-0 space-y-7 px-4 pb-8 pt-2 text-gray-900 sm:space-y-9 sm:px-0 sm:pb-0 sm:pt-0 dark:text-gray-100"
    >
      <NSpin :show="loading">
        <div v-if="overview" class="min-w-0 space-y-7 sm:space-y-9">
          <!-- 我的邀请人 -->
          <section v-if="overview.invitedBy" class="min-w-0">
            <div class="mb-3 flex items-center justify-between gap-3">
              <h2 class="text-lg font-medium">我的邀请人</h2>
            </div>
            <div
              class="surface-raised flex items-center gap-3 rounded-card px-3 py-3"
            >
              <template v-if="overview.invitedBy.source === 'user'">
                <NAvatar
                  round
                  :size="40"
                  class="shrink-0"
                  :src="
                    overview.invitedBy.inviter?.avatarUrl ||
                    '/Transparent_Akkarin.jpg'
                  "
                />
                <div class="min-w-0">
                  <div
                    class="break-words text-sm font-medium text-gray-800 dark:text-zinc-100"
                  >
                    {{ overview.invitedBy.inviter?.maskedName || "神秘好友" }}
                    <span
                      class="font-normal text-gray-500 dark:text-gray-400"
                      >邀请你加入</span
                    >
                  </div>
                  <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                    加入时间：{{ formatTime(overview.invitedBy.joinedAt) }}
                  </div>
                </div>
              </template>
              <template v-else>
                <div
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
                >
                  <Icon
                    name="fluent:shield-checkmark-24-regular"
                    width="20"
                    height="20"
                  />
                </div>
                <div class="min-w-0">
                  <div class="text-sm text-gray-800 dark:text-zinc-100">
                    通过
                    <span class="font-medium">系统邀请码</span>
                    加入
                  </div>
                  <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                    加入时间：{{ formatTime(overview.invitedBy.joinedAt) }}
                  </div>
                </div>
              </template>
            </div>
          </section>

          <!-- 生成邀请码 -->
          <section class="min-w-0">
            <div
              class="mb-3 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
            >
              <h2 class="text-lg font-medium">生成邀请码</h2>
              <span class="text-xs text-gray-500 dark:text-gray-400">
                每个邀请码仅可使用一次{{
                  overview.policy.defaultExpireDays === null
                    ? "，默认无期限"
                    : `，默认 ${overview.policy.defaultExpireDays} 天有效`
                }}
              </span>
            </div>

            <div class="space-y-3">
              <NAlert
                v-if="!overview.policy.enabled"
                type="warning"
                :bordered="false"
              >
                管理员已关闭用户自助邀请功能
              </NAlert>

              <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div class="surface-raised rounded-control p-3">
                  <div class="mb-1 text-[11px] text-gray-400">邮箱验证</div>
                  <div
                    class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-relaxed"
                    :class="
                      emailState.ok
                        ? 'text-gray-600 dark:text-zinc-300'
                        : 'text-orange-500'
                    "
                  >
                    <span class="shrink-0">{{
                      emailState.ok ? "✓" : "✗"
                    }}</span>
                    <span class="min-w-0 break-words">{{
                      emailState.text
                    }}</span>
                    <NButton
                      v-if="!emailState.ok"
                      size="tiny"
                      secondary
                      class="ml-auto"
                      @click="router.push('/user/info/email')"
                    >
                      去验证邮箱
                    </NButton>
                  </div>
                </div>

                <div class="surface-raised rounded-control p-3">
                  <div class="mb-1 text-[11px] text-gray-400">注册天数</div>
                  <div
                    class="flex items-start gap-1.5 text-xs leading-relaxed"
                    :class="
                      daysState.ok
                        ? 'text-gray-600 dark:text-zinc-300'
                        : 'text-orange-500'
                    "
                  >
                    <span class="shrink-0">{{
                      daysState.ok ? "✓" : "✗"
                    }}</span>
                    <span class="min-w-0 break-words">{{ daysState.text }}</span>
                  </div>
                </div>

                <div class="surface-raised rounded-control p-3">
                  <div class="mb-1 text-[11px] text-gray-400">本月额度</div>
                  <div
                    class="flex items-start gap-1.5 text-xs leading-relaxed"
                    :class="
                      quotaState.ok
                        ? 'text-gray-600 dark:text-zinc-300'
                        : 'text-orange-500'
                    "
                  >
                    <span class="shrink-0">{{
                      quotaState.ok ? "✓" : "✗"
                    }}</span>
                    <div class="min-w-0 break-words">
                      <div>{{ quotaState.text }}</div>
                      <div class="mt-0.5 text-[11px] text-gray-400">
                        {{ quotaState.subtext }}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <span class="w-full text-xs text-gray-500 sm:w-auto dark:text-gray-400"
                  >有效期</span
                >
                <button
                  v-for="option in expireOptions"
                  :key="expireKey(option)"
                  type="button"
                  class="rounded-pill px-3.5 py-1.5 text-sm transition"
                  :class="
                    selectedExpire === option
                      ? 'bg-blue-600 text-white dark:bg-blue-500'
                      : 'surface-control text-gray-600 dark:text-gray-300'
                  "
                  @click="selectedExpire = option"
                >
                  {{ expireLabel(option) }}
                </button>
              </div>

              <div class="flex flex-wrap items-center gap-2 pt-0.5">
                <NButton
                  secondary
                  type="primary"
                  :loading="generating"
                  :disabled="!overview.eligibility.canCreate"
                  @click="generate"
                >
                  <template #icon>
                    <Icon icon="fluent:add-24-regular" width="16" height="16" />
                  </template>
                  生成邀请码
                </NButton>
                <span
                  v-if="
                    !overview.eligibility.canCreate &&
                    overview.eligibility.blockedReason
                  "
                  class="text-xs text-orange-500"
                >
                  {{ overview.eligibility.blockedReason }}
                </span>
              </div>

              <p
                v-if="overview.isAdmin"
                class="text-xs leading-relaxed text-gray-500 dark:text-gray-400"
              >
                你拥有管理员权限，可前往
                <NuxtLink
                  to="/admin/invite"
                  class="text-blue-500 hover:underline"
                  >邀请码管理</NuxtLink
                >
                批量签发系统邀请码（不受月度额度限制）。
              </p>
            </div>
          </section>

          <!-- 我的邀请码 -->
          <section class="min-w-0">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-lg font-medium">我的邀请码</h2>
              <span class="text-xs text-gray-500 dark:text-gray-400">
                显示 {{ filteredCodes.length }} / 共 {{ codeCounts.total }} 条
              </span>
            </div>

            <div
              v-if="codeCounts.total === 0"
              class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/70 rounded-card"
            >
              <div class="text-sm text-gray-500 dark:text-gray-400">
                还没有生成邀请码
              </div>
            </div>

            <template v-else>
              <div
                class="invite-filter-bar mb-3 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
              >
                <div
                  class="grid min-w-0 gap-2"
                  :class="
                    showCodeSourceFilter
                      ? 'grid-cols-2 sm:flex sm:items-center'
                      : 'grid-cols-1'
                  "
                >
                  <NSelect
                    v-model:value="codeFilters.status"
                    size="small"
                    :options="codeStatusOptions"
                    class="w-full min-w-0 sm:!w-36"
                    aria-label="按状态筛选邀请码"
                  />
                  <NSelect
                    v-if="showCodeSourceFilter"
                    v-model:value="codeFilters.source"
                    size="small"
                    :options="codeSourceOptions"
                    class="w-full min-w-0 sm:!w-36"
                    aria-label="按来源筛选邀请码"
                  />
                </div>
                <div class="flex min-w-0 flex-1 items-center gap-2">
                  <NInput
                    v-model:value="codeFilters.keyword"
                    size="small"
                    clearable
                    placeholder="搜索邀请码 / 使用人"
                    class="min-w-0 flex-1"
                    aria-label="搜索邀请码或使用人昵称"
                  >
                    <template #prefix>
                      <Icon
                        icon="fluent:search-24-regular"
                        width="14"
                        height="14"
                        class="text-gray-400"
                      />
                    </template>
                  </NInput>
                  <NButton
                    v-if="codeFilterActive"
                    size="small"
                    secondary
                    class="shrink-0"
                    @click="resetCodeFilters"
                  >
                    重置
                  </NButton>
                </div>
              </div>

              <div
                v-if="filteredCodes.length === 0"
                class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/70 rounded-card"
              >
                <div class="text-sm text-gray-500 dark:text-gray-400">
                  当前筛选条件下没有邀请码
                </div>
                <NButton
                  secondary
                  size="small"
                  class="mt-3"
                  @click="resetCodeFilters"
                >
                  重置筛选
                </NButton>
              </div>

              <template v-else>
                <div class="space-y-2">
                  <div
                    v-for="item in pagedCodes.items"
                    :key="item.code"
                    class="surface-raised rounded-card p-3"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <span
                        class="break-all font-mono text-sm font-semibold tracking-wider text-gray-800 dark:text-zinc-100"
                        >{{ item.code }}</span
                      >
                      <NTag
                        :type="statusMeta[item.status].type"
                        size="small"
                        :bordered="false"
                      >
                        {{ statusMeta[item.status].label }}
                      </NTag>
                      <NTag size="small" :bordered="false">
                        {{ item.source === "admin" ? "系统签发" : "自助生成" }}
                      </NTag>
                    </div>
                    <div
                      class="mt-1.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400"
                    >
                      <span>创建于 {{ formatTime(item.createTime) }}</span>
                      <span> · {{ codeExpiryText(item) }}</span>
                    </div>
                    <div
                      v-if="item.usedBy"
                      class="mt-1.5 break-words text-xs text-gray-600 dark:text-zinc-300"
                    >
                      已被 {{ item.usedBy.name }} 使用
                    </div>
                    <div class="mt-2.5 flex flex-wrap gap-2">
                      <NButton size="small" secondary @click="copyCode(item.code)">
                        <template #icon>
                          <Icon
                            icon="fluent:copy-24-regular"
                            width="14"
                            height="14"
                          />
                        </template>
                        复制邀请码
                      </NButton>
                      <NButton
                        v-if="item.status === 'valid'"
                        size="small"
                        secondary
                        @click="copyLink(item.code)"
                      >
                        <template #icon>
                          <Icon
                            icon="fluent:link-24-regular"
                            width="14"
                            height="14"
                          />
                        </template>
                        复制注册链接
                      </NButton>
                      <NPopconfirm
                        v-if="item.status === 'valid'"
                        @positive-click="revoke(item.code)"
                      >
                        <template #trigger>
                          <NButton
                            size="small"
                            secondary
                            type="error"
                            :loading="revokingCode === item.code"
                          >
                            撤销
                          </NButton>
                        </template>
                        撤销后该邀请码将无法用于注册，确定撤销？
                      </NPopconfirm>
                    </div>
                  </div>
                </div>

                <div
                  v-if="pagedCodes.totalPages > 1"
                  class="mt-4 flex min-w-0 justify-center overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  <NPagination
                    v-model:page="codePage"
                    :page-size="USER_INVITE_PAGE_SIZE"
                    :item-count="filteredCodes.length"
                    :page-slot="5"
                  />
                </div>
              </template>
            </template>
          </section>

          <!-- 我邀请的好友 -->
          <section class="min-w-0">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-lg font-medium">我邀请的好友</h2>
              <span class="text-xs text-gray-500 dark:text-gray-400">
                显示 {{ filteredFriends.length }} / 共
                {{ friendCounts.total }} 人
              </span>
            </div>

            <div
              v-if="friendCounts.total === 0"
              class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/70 rounded-card"
            >
              <div class="text-sm text-gray-500 dark:text-gray-400">
                还没有好友通过你的邀请码注册
              </div>
            </div>

            <template v-else>
              <div
                class="invite-filter-bar mb-3 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
              >
                <NSelect
                  v-if="showFriendSourceFilter"
                  v-model:value="friendFilters.source"
                  size="small"
                  :options="friendSourceOptions"
                  class="w-full min-w-0 sm:!w-40"
                  aria-label="按来源筛选好友"
                />
                <div class="flex min-w-0 flex-1 items-center gap-2">
                  <NInput
                    v-model:value="friendFilters.keyword"
                    size="small"
                    clearable
                    placeholder="搜索昵称 / 邀请码"
                    class="min-w-0 flex-1"
                    aria-label="搜索好友昵称或邀请码"
                  >
                    <template #prefix>
                      <Icon
                        icon="fluent:search-24-regular"
                        width="14"
                        height="14"
                        class="text-gray-400"
                      />
                    </template>
                  </NInput>
                  <NButton
                    v-if="friendFilterActive"
                    size="small"
                    secondary
                    class="shrink-0"
                    @click="resetFriendFilters"
                  >
                    重置
                  </NButton>
                </div>
              </div>

              <div
                v-if="filteredFriends.length === 0"
                class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/70 rounded-card"
              >
                <div class="text-sm text-gray-500 dark:text-gray-400">
                  当前筛选条件下没有好友
                </div>
                <NButton
                  secondary
                  size="small"
                  class="mt-3"
                  @click="resetFriendFilters"
                >
                  重置筛选
                </NButton>
              </div>

              <template v-else>
                <div class="space-y-2">
                  <div
                    v-for="friend in pagedFriends.items"
                    :key="friend.id"
                    class="surface-raised flex items-center gap-3 rounded-card px-3 py-2.5"
                  >
                    <NAvatar
                      round
                      :size="36"
                      class="shrink-0"
                      :src="friend.avatarUrl || '/Transparent_Akkarin.jpg'"
                    />
                    <div class="min-w-0 flex-1">
                      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          class="min-w-0 max-w-full truncate text-sm font-medium text-gray-800 dark:text-zinc-100"
                        >
                          {{ friend.name }}
                        </span>
                        <span
                          v-if="friend.source === 'admin'"
                          class="shrink-0 rounded-xs bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
                        >
                          系统签发
                        </span>
                      </div>
                      <div
                        class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500 dark:text-gray-400"
                      >
                        <span>注册于 {{ formatTime(friend.registerTime) }}</span>
                        <span class="break-all font-mono"
                          >邀请码 {{ friend.inviteCode }}</span
                        >
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  v-if="pagedFriends.totalPages > 1"
                  class="mt-4 flex min-w-0 justify-center overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  <NPagination
                    v-model:page="friendPage"
                    :page-size="USER_INVITE_PAGE_SIZE"
                    :item-count="filteredFriends.length"
                    :page-slot="5"
                  />
                </div>
              </template>
            </template>
          </section>
        </div>

        <div
          v-else-if="!loading"
          class="surface-card bg-[#F4F5F7] px-4 py-10 text-center dark:bg-zinc-800/70 rounded-card"
        >
          <NEmpty description="暂未获取到邀请信息" />
        </div>
        <div v-else class="min-h-[40vh]"></div>
      </NSpin>
    </div>
  </ContainerPageMobileFull>
</template>

<script setup lang="ts">
import { useClipboard } from "@vueuse/core";
import dayjs from "dayjs";
import { buildInviteExpireOptions } from "@lavaanime/shared";
import type {
  InviteCodeStatus,
  UserInviteCodeItem,
  UserInviteOverview,
} from "@lavaanime/shared";
import {
  USER_INVITE_PAGE_SIZE,
  createAllInviteCodeFilters,
  createAllInvitedUserFilters,
  createDefaultInviteCodeFilters,
  createDefaultInvitedUserFilters,
  filterInviteCodes,
  filterInvitedUsers,
  getInviteCodeCounts,
  getInvitedUserCounts,
  isInviteCodeFilterActive,
  isInvitedUserFilterActive,
  paginateItems,
} from "~/utils/user-invite-list";
import type {
  InviteCodeFilterState,
  InvitedUserFilterState,
} from "~/utils/user-invite-list";

useHead({ title: "邀请好友" });

const message = useMessage();
const router = useRouter();
const { copy } = useClipboard();

const overview = ref<UserInviteOverview | null>(null);
const loading = ref(true);
const generating = ref(false);
const revokingCode = ref<string | null>(null);
const selectedExpire = ref<number | null>(7);
let expireInitialized = false;
let filtersInitialized = false;

const codeFilters = ref<InviteCodeFilterState>(createAllInviteCodeFilters());
const friendFilters = ref<InvitedUserFilterState>(
  createAllInvitedUserFilters(),
);
const codePage = ref(1);
const friendPage = ref(1);

const expireOptions = computed<Array<number | null>>(() =>
  overview.value
    ? buildInviteExpireOptions(overview.value.policy)
    : [7, 30, 90, null],
);

const statusMeta: Record<
  InviteCodeStatus,
  { label: string; type: "success" | "info" | "warning" | "error" }
> = {
  valid: { label: "有效", type: "success" },
  used: { label: "已使用", type: "info" },
  expired: { label: "已过期", type: "warning" },
  revoked: { label: "已撤销", type: "error" },
};

const codeCounts = computed(() =>
  getInviteCodeCounts(overview.value?.codes ?? []),
);
const showCodeSourceFilter = computed(() => codeCounts.value.admin > 0);
const codeStatusOptions = computed(() => [
  { label: `全部状态 (${codeCounts.value.total})`, value: "all" },
  { label: `有效 (${codeCounts.value.valid})`, value: "valid" },
  { label: `已使用 (${codeCounts.value.used})`, value: "used" },
  { label: `已过期 (${codeCounts.value.expired})`, value: "expired" },
  { label: `已撤销 (${codeCounts.value.revoked})`, value: "revoked" },
]);
const codeSourceOptions = computed(() => [
  { label: `全部来源 (${codeCounts.value.total})`, value: "all" },
  { label: `自助生成 (${codeCounts.value.user})`, value: "user" },
  { label: `系统签发 (${codeCounts.value.admin})`, value: "admin" },
]);
const codeFilterActive = computed(() =>
  isInviteCodeFilterActive(codeFilters.value),
);
const filteredCodes = computed(() =>
  filterInviteCodes(overview.value?.codes ?? [], codeFilters.value),
);
const pagedCodes = computed(() =>
  paginateItems(filteredCodes.value, codePage.value, USER_INVITE_PAGE_SIZE),
);

const friendCounts = computed(() =>
  getInvitedUserCounts(overview.value?.invitedUsers ?? []),
);
const showFriendSourceFilter = computed(() => friendCounts.value.admin > 0);
const friendSourceOptions = computed(() => [
  { label: `全部来源 (${friendCounts.value.total})`, value: "all" },
  { label: `自助邀请 (${friendCounts.value.user})`, value: "user" },
  { label: `系统邀请码 (${friendCounts.value.admin})`, value: "admin" },
]);
const friendFilterActive = computed(() =>
  isInvitedUserFilterActive(friendFilters.value),
);
const filteredFriends = computed(() =>
  filterInvitedUsers(overview.value?.invitedUsers ?? [], friendFilters.value),
);
const pagedFriends = computed(() =>
  paginateItems(filteredFriends.value, friendPage.value, USER_INVITE_PAGE_SIZE),
);

watch(
  () => [codeFilters.value.status, codeFilters.value.source, codeFilters.value.keyword],
  () => {
    codePage.value = 1;
  },
);
watch(
  () => [friendFilters.value.source, friendFilters.value.keyword],
  () => {
    friendPage.value = 1;
  },
);
watch(
  () => pagedCodes.value.page,
  (safePage) => {
    if (codePage.value !== safePage) codePage.value = safePage;
  },
  { flush: "sync" },
);
watch(
  () => pagedFriends.value.page,
  (safePage) => {
    if (friendPage.value !== safePage) friendPage.value = safePage;
  },
  { flush: "sync" },
);

function syncFilterDefaults(data: UserInviteOverview) {
  if (filtersInitialized) return;
  codeFilters.value = createDefaultInviteCodeFilters(data.codes, data.isAdmin);
  friendFilters.value = createDefaultInvitedUserFilters(
    data.invitedUsers,
    data.isAdmin,
  );
  filtersInitialized = true;
}

function resetCodeFilters() {
  codeFilters.value = createAllInviteCodeFilters();
  codePage.value = 1;
}

function resetFriendFilters() {
  friendFilters.value = createAllInvitedUserFilters();
  friendPage.value = 1;
}

const emailState = computed(() => {
  const email = overview.value?.eligibility.email;
  if (!email) return { ok: false, text: "" };
  if (email.satisfied) {
    if (email.exempt && !email.verified) {
      return { ok: true, text: "白名单豁免邮箱验证" };
    }
    if (!email.required) return { ok: true, text: "无需邮箱验证" };
    return { ok: true, text: "邮箱已验证" };
  }
  return { ok: false, text: "尚未验证邮箱" };
});

const daysState = computed(() => {
  const days = overview.value?.eligibility.registerDays;
  if (!days) return { ok: false, text: "" };
  if (days.exempt) return { ok: true, text: "白名单豁免注册天数限制" };
  if (days.required <= 0) {
    return { ok: true, text: `已注册 ${days.registeredDays} 天，无天数限制` };
  }
  if (days.satisfied) {
    return { ok: true, text: `已注册 ${days.registeredDays} 天` };
  }
  return {
    ok: false,
    text: `已注册 ${days.registeredDays} / ${days.required} 天，还差 ${days.remainingDays} 天解锁`,
  };
});

const quotaState = computed(() => {
  const quota = overview.value?.eligibility.quota;
  if (!quota) return { ok: false, text: "", subtext: "" };
  const prefix = quota.overridden ? "本月剩余（单人额度）" : "本月剩余";
  const text = `${prefix} ${quota.remaining} / ${quota.effectiveQuota} 个`;
  const subtext =
    quota.usedCount > 0
      ? `已生成 ${quota.usedCount} 个 · 次月 1 日（北京时间）刷新`
      : "次月 1 日（北京时间）刷新";
  return { ok: quota.satisfied, text, subtext };
});

function formatTime(value: string | null | undefined) {
  return value ? dayjs(value).format("YYYY-MM-DD HH:mm") : "—";
}

function expireLabel(day: number | null) {
  return day === null ? "无期限" : `${day} 天`;
}

function expireKey(day: number | null) {
  return day === null ? "never" : String(day);
}

function codeExpiryText(item: UserInviteCodeItem) {
  if (item.status === "revoked") {
    return `已于 ${formatTime(item.revokedAt)} 撤销`;
  }
  if (item.status === "used") {
    const expiry = item.expirationTime
      ? `有效期至 ${formatTime(item.expirationTime)}`
      : "永久有效";
    return `使用于 ${formatTime(item.useTime)} · ${expiry}`;
  }
  if (item.status === "expired") {
    return `已于 ${formatTime(item.expirationTime)} 过期`;
  }
  return item.expirationTime
    ? `有效期至 ${formatTime(item.expirationTime)}`
    : "永久有效";
}

function syncExpireSelection(data: UserInviteOverview) {
  const options = buildInviteExpireOptions(data.policy);
  if (!expireInitialized || !options.includes(selectedExpire.value)) {
    const preferred = data.policy.defaultExpireDays;
    if (preferred !== null && options.includes(preferred)) {
      selectedExpire.value = preferred;
    } else if (preferred === null && options.includes(null)) {
      selectedExpire.value = null;
    } else if (options.includes(7)) {
      selectedExpire.value = 7;
    } else {
      selectedExpire.value = options[0] ?? 7;
    }
    expireInitialized = true;
  }
}

async function fetchOverview(initial = false) {
  if (initial) loading.value = true;
  try {
    const result = await api.get("/v2/user/invite/get");
    if (result.data?.code === 200) {
      overview.value = result.data.data as UserInviteOverview;
      syncExpireSelection(overview.value);
      syncFilterDefaults(overview.value);
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    loading.value = false;
  }
}

async function generate() {
  if (!overview.value || generating.value) return;
  generating.value = true;
  try {
    const result = await api.post("/v2/user/invite/new", {
      expireDays: selectedExpire.value,
    });
    if (result.data?.code === 200) {
      message.success("邀请码已生成");
      await fetchOverview();
      codePage.value = 1;
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    generating.value = false;
  }
}

async function revoke(code: string) {
  revokingCode.value = code;
  try {
    const result = await api.post("/v2/user/invite/revoke", { code });
    if (result.data?.code === 200) {
      message.success(result.data.message || "邀请码已撤销");
      await fetchOverview();
    }
  } catch (_error) {
    // 错误由全局拦截器提示
  } finally {
    revokingCode.value = null;
  }
}

function inviteLink(code: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/auth/register?invite=${encodeURIComponent(code)}`;
}

function copyCode(code: string) {
  copy(code);
  message.success("已复制邀请码");
}

function copyLink(code: string) {
  copy(inviteLink(code));
  message.success("已复制注册链接");
}

onMounted(() => {
  void fetchOverview(true);
});
</script>

<style scoped>
.invite-filter-bar :deep(.n-input),
.invite-filter-bar :deep(.n-base-selection) {
  background-color: var(--surface-control);
}

@media (hover: hover) {
  .invite-filter-bar :deep(.n-input:hover),
  .invite-filter-bar :deep(.n-base-selection:hover) {
    background-color: var(--surface-control-hover);
  }
}
</style>
