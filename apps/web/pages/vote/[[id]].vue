<template>
  <div class="mx-auto max-w-[1180px] px-4 pb-28 pt-4 text-gray-900 dark:text-zinc-100 sm:px-6 lg:px-8 lg:pt-6">
    <!-- 加载骨架 -->
    <template v-if="loading">
      <div class="animate-pulse space-y-5">
        <div class="flex gap-2">
          <div class="h-7 w-36 rounded-pill bg-[#ECEEF1] dark:bg-zinc-800"></div>
          <div class="h-7 w-28 rounded-pill bg-[#ECEEF1] dark:bg-zinc-800"></div>
        </div>
        <div class="space-y-3">
          <div class="h-9 w-3/4 rounded-control bg-[#ECEEF1] dark:bg-zinc-800"></div>
          <div class="h-4 w-2/3 rounded-control bg-[#ECEEF1] dark:bg-zinc-800"></div>
        </div>
        <div class="h-32 rounded-card bg-[#F4F5F7] dark:bg-zinc-900"></div>
        <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <div
            v-for="n in 8"
            :key="n"
            class="space-y-2 rounded-card bg-[#F4F5F7] p-2.5 dark:bg-zinc-900"
          >
            <div class="aspect-[2/3] w-full rounded-control bg-[#E6E8EC] dark:bg-zinc-800"></div>
            <div class="h-4 w-4/5 rounded-xs bg-[#E6E8EC] dark:bg-zinc-800"></div>
            <div class="h-3 w-1/2 rounded-xs bg-[#E6E8EC] dark:bg-zinc-800"></div>
          </div>
        </div>
      </div>
    </template>

    <!-- 加载失败 / 暂无投票 -->
    <div
      v-else-if="loadError || !detail"
      class="flex min-h-[60vh] flex-col items-center justify-center text-center"
    >
      <div
        class="grid h-14 w-14 place-items-center rounded-pill bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" class="h-7 w-7">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m-9 0h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm4 5 2 2 4-4"
          />
        </svg>
      </div>
      <h1 class="mt-4 text-lg font-semibold">暂时无法查看投票</h1>
      <p class="mt-1.5 max-w-md text-sm text-gray-500 dark:text-gray-400">
        {{ loadError || "当前没有可展示的新番投票期次" }}
      </p>
      <div class="mt-5 flex items-center gap-2">
        <button
          type="button"
          class="rounded-control bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 active:scale-95"
          @click="loadDetail()"
        >
          重新加载
        </button>
        <NuxtLink
          to="/"
          class="rounded-control bg-[#F0F1F3] px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-[#E6E8EC] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          返回首页
        </NuxtLink>
      </div>
    </div>

    <template v-else>
      <!-- 期次切换 -->
      <div
        v-if="switcherPolls.length > 1"
        class="mb-4 flex items-center gap-2 overflow-x-auto pb-1"
      >
        <span class="shrink-0 text-xs text-gray-500 dark:text-gray-400">期次</span>
        <button
          v-for="item in switcherPolls"
          :key="item.id"
          type="button"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs font-medium transition"
          :class="
            item.id === detail.poll.id
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-[#F0F1F3] text-gray-600 hover:bg-[#E6E8EC] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
          "
          @click="switchPoll(item.id)"
        >
          <span>{{ item.seasonYear }}年{{ item.seasonMonth }}月{{ seasonName(item.seasonMonth) }}</span>
          <span
            class="h-1.5 w-1.5 rounded-pill"
            :class="
              item.id === detail.poll.id
                ? 'bg-white/80'
                : item.phase === 'open'
                  ? 'bg-emerald-500'
                  : item.phase === 'upcoming'
                    ? 'bg-amber-500'
                    : 'bg-gray-400 dark:bg-zinc-500'
            "
          ></span>
        </button>
      </div>

      <!-- 标题区（开放式排版） -->
      <header class="pb-5">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-medium"
            :class="phaseBadgeClass"
          >
            <span class="relative flex h-1.5 w-1.5">
              <span
                v-if="effectivePhase === 'open'"
                class="absolute inline-flex h-full w-full animate-ping rounded-pill bg-emerald-400 opacity-70"
              ></span>
              <span
                class="relative inline-flex h-1.5 w-1.5 rounded-pill"
                :class="
                  effectivePhase === 'open'
                    ? 'bg-emerald-500'
                    : effectivePhase === 'upcoming'
                      ? 'bg-amber-500'
                      : 'bg-gray-400'
                "
              ></span>
            </span>
            {{ phaseText }}
          </span>
          <span
            class="rounded-pill bg-blue-600/10 px-2.5 py-1 text-xs font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
          >
            {{ detail.poll.seasonYear }}年{{ detail.poll.seasonMonth }}月 ·
            {{ seasonName(detail.poll.seasonMonth) }}新番
          </span>
        </div>

        <h1 class="mt-3 text-2xl font-bold tracking-tight sm:text-[32px] sm:leading-tight">
          {{ detail.poll.title }}
        </h1>

        <div
          class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-gray-600 dark:text-gray-300"
        >
          <span
            class="inline-flex items-center gap-1.5 font-medium"
            :class="
              effectivePhase === 'open'
                ? 'text-blue-600 dark:text-blue-400'
                : effectivePhase === 'upcoming'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-gray-500 dark:text-gray-400'
            "
          >
            <svg viewBox="0 0 20 20" fill="currentColor" class="h-4 w-4">
              <path
                fill-rule="evenodd"
                d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm.75-13a.75.75 0 0 0-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 0 0 0-1.5h-3.25V5Z"
                clip-rule="evenodd"
              />
            </svg>
            {{ countdownText }}
          </span>
          <span v-if="detail.totalVoters !== null">已有 <strong class="font-semibold text-gray-900 dark:text-zinc-100">{{ detail.totalVoters }}</strong> 人参与</span>
          <span>{{ detail.options.length }} 部候选</span>
          <span>每人最多选 {{ detail.poll.maxVotes }} 部</span>
          <span class="hidden sm:inline">截止 {{ formatDateTime(detail.poll.endTime) }}</span>
        </div>
        <div class="mt-2 text-xs text-gray-500 dark:text-gray-400 sm:hidden">
          投票时间 {{ formatDateTime(detail.poll.startTime) }} ~ {{ formatDateTime(detail.poll.endTime) }}
        </div>
      </header>

      <!-- 投票说明与导视链接 -->
      <section class="surface-card rounded-card bg-[#F4F5F7] px-4 py-4 dark:bg-zinc-800/80 sm:px-5">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0 flex-1">
            <h2 class="text-sm font-semibold text-gray-900 dark:text-zinc-100">投票说明</h2>
            <p
              v-if="detail.poll.description"
              class="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-600 dark:text-gray-300"
            >
              {{ detail.poll.description }}
            </p>
            <p v-else class="mt-2 text-sm text-gray-500 dark:text-gray-400">
              选择你期待的新番，每人最多可选择 {{ detail.poll.maxVotes }} 部，截止前可随时修改自己的选择与备注。
            </p>
            <p class="mt-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              <template v-if="effectivePhase === 'closed'">
                投票已截止，当前页面按最终得票数自动排序展示。
              </template>
              <template v-else-if="effectivePhase === 'upcoming'">
                投票将于 {{ formatDateTime(detail.poll.startTime) }} 开始，截止后将自动切换为纯票数排行。
              </template>
              <template v-else-if="!voteCountsVisible">
                当前未公开实时票数，截止后公布排行。
              </template>
              <template v-else>
                截止时间 {{ formatDateTime(detail.poll.endTime) }}，截止后将自动切换为纯票数排行展示。
              </template>
            </p>
          </div>
          <div
            v-if="detail.poll.guideLinks.length > 0"
            class="shrink-0 lg:max-w-[48%]"
          >
            <div class="text-xs font-medium text-gray-500 dark:text-gray-400">导视链接</div>
            <div class="mt-2 flex flex-wrap gap-2">
              <a
                v-for="link in detail.poll.guideLinks"
                :key="link.url + link.title"
                :href="link.url"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex max-w-full items-center gap-1 rounded-control surface-control px-3 py-1.5 text-xs font-medium text-blue-600 transition active:scale-95 dark:text-blue-400 sm:text-sm"
              >
                <span class="truncate">{{ link.title }}</span>
                <svg viewBox="0 0 20 20" fill="currentColor" class="h-3 w-3 shrink-0 opacity-70">
                  <path
                    fill-rule="evenodd"
                    d="M4.25 5.5a.75.75 0 0 0-.75.75v8.5c0 .414.336.75.75.75h8.5a.75.75 0 0 0 .75-.75v-4a.75.75 0 0 1 1.5 0v4A2.25 2.25 0 0 1 12.75 17h-8.5A2.25 2.25 0 0 1 2 14.75v-8.5A2.25 2.25 0 0 1 4.25 4h5a.75.75 0 0 1 0 1.5h-5Z"
                    clip-rule="evenodd"
                  />
                  <path
                    fill-rule="evenodd"
                    d="M6.194 12.753a.75.75 0 0 0 1.06.053L16.5 4.44v2.81a.75.75 0 0 0 1.5 0v-4.5a.75.75 0 0 0-.75-.75h-4.5a.75.75 0 0 0 0 1.5h2.553l-9.056 8.194a.75.75 0 0 0-.053 1.06Z"
                    clip-rule="evenodd"
                  />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </section>

      <!-- 我的备注（已截止只读展示） -->
      <section
        v-if="effectivePhase === 'closed' && savedRemark"
        class="mt-4 rounded-card bg-blue-50/70 px-4 py-3 text-sm dark:bg-blue-950/30"
      >
        <span class="font-medium text-blue-700 dark:text-blue-300">我的备注：</span>
        <span class="whitespace-pre-line text-gray-700 dark:text-gray-200">{{ savedRemark }}</span>
      </section>

      <!-- 工具栏：搜索 / 排序 / 筛选 -->
      <section v-if="detail.options.length > 0" class="mt-5">
        <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div class="relative w-full lg:max-w-xs">
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
            >
              <path
                fill-rule="evenodd"
                d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9Z"
                clip-rule="evenodd"
              />
            </svg>
            <input
              v-model="query"
              type="text"
              placeholder="搜索番剧名称、原名或标签"
              class="w-full rounded-control border-0 bg-[#F0F1F3] py-2 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <button
              v-if="query"
              type="button"
              aria-label="清空搜索"
              class="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-pill text-gray-400 transition hover:bg-black/5 hover:text-gray-600 dark:hover:bg-white/10"
              @click="query = ''"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" class="h-4 w-4">
                <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
              </svg>
            </button>
          </div>

          <div class="flex items-center gap-2">
            <div
              v-if="effectivePhase !== 'closed'"
              class="inline-flex rounded-control bg-[#ECEEF1] p-1 dark:bg-zinc-800"
            >
              <button
                type="button"
                class="rounded-control px-3 py-1.5 text-xs font-medium transition"
                :class="
                  sortMode === 'airDate'
                    ? 'bg-white text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                    : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                "
                @click="sortMode = 'airDate'"
              >
                按开播日期
              </button>
              <button
                v-if="voteCountsVisible"
                type="button"
                class="rounded-control px-3 py-1.5 text-xs font-medium transition"
                :class="
                  sortMode === 'votes'
                    ? 'bg-white text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                    : 'text-gray-600 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                "
                @click="sortMode = 'votes'"
              >
                按票数
              </button>
            </div>
            <span
              v-else
              class="inline-flex items-center gap-1.5 rounded-pill bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-600 dark:bg-zinc-800 dark:text-zinc-300"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" class="h-3.5 w-3.5">
                <path
                  fill-rule="evenodd"
                  d="M10 2a.75.75 0 0 1 .75.75v.258a6.5 6.5 0 0 1 5.5 6.992.75.75 0 0 1-1.5 0 5 5 0 1 0-9.5 2.5.75.75 0 1 1-1.06 1.06A6.5 6.5 0 0 1 9.25 3.008V2.75A.75.75 0 0 1 10 2Z"
                  clip-rule="evenodd"
                />
                <path d="M10 6a.75.75 0 0 1 .75.75v3.19l1.72 1.72a.75.75 0 1 1-1.06 1.06l-1.94-1.94A.75.75 0 0 1 9.25 10V6.75A.75.75 0 0 1 10 6Z" />
              </svg>
              最终票数排行
            </span>
          </div>
        </div>

        <div class="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            class="shrink-0 rounded-pill px-3 py-1.5 text-xs font-medium transition"
            :class="
              filterMode === 'all'
                ? 'bg-blue-600 text-white'
                : 'bg-[#F0F1F3] text-gray-600 hover:bg-[#E6E8EC] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
            "
            @click="setFilterAll"
          >
            全部
          </button>
          <button
            v-if="selectedIds.length > 0 || effectivePhase !== 'closed'"
            type="button"
            class="shrink-0 rounded-pill px-3 py-1.5 text-xs font-medium transition"
            :class="
              filterMode === 'selected'
                ? 'bg-blue-600 text-white'
                : 'bg-[#F0F1F3] text-gray-600 hover:bg-[#E6E8EC] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
            "
            @click="setFilterSelected"
          >
            我的已选（{{ selectedIds.length }}）
          </button>
          <span
            v-if="hotTags.length > 0"
            class="mx-1 h-4 w-px shrink-0 bg-gray-200 dark:bg-zinc-700"
          ></span>
          <button
            v-for="tag in hotTags"
            :key="tag"
            type="button"
            class="shrink-0 rounded-pill px-3 py-1.5 text-xs font-medium transition"
            :class="
              filterMode === 'tag' && activeTag === tag
                ? 'bg-blue-600 text-white'
                : 'bg-[#F0F1F3] text-gray-600 hover:bg-[#E6E8EC] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
            "
            @click="toggleTag(tag)"
          >
            {{ tag }}
          </button>
        </div>
      </section>

      <!-- 空状态 -->
      <div
        v-if="detail.options.length === 0"
        class="mt-5 flex flex-col items-center justify-center rounded-card bg-[#F4F5F7] px-6 py-16 text-center dark:bg-zinc-900"
      >
        <div class="text-base font-medium text-gray-700 dark:text-zinc-200">候选番剧正在准备中</div>
        <p class="mt-1.5 text-sm text-gray-500 dark:text-gray-400">
          管理员导入本季新番后，候选列表会出现在这里。
        </p>
      </div>
      <div
        v-else-if="displayOptions.length === 0"
        class="mt-5 flex flex-col items-center justify-center rounded-card bg-[#F4F5F7] px-6 py-14 text-center dark:bg-zinc-900"
      >
        <div class="text-base font-medium text-gray-700 dark:text-zinc-200">没有符合条件的候选番</div>
        <p class="mt-1.5 text-sm text-gray-500 dark:text-gray-400">
          试试更换关键词或清空筛选条件。
        </p>
        <button
          type="button"
          class="mt-4 rounded-control bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 active:scale-95"
          @click="resetFilters"
        >
          清空筛选
        </button>
      </div>

      <!-- 开放 / 未开始：候选网格 -->
      <template v-else-if="effectivePhase !== 'closed'">
        <!-- 手机端紧凑横向卡片 -->
        <div class="mt-4 space-y-2.5 sm:hidden">
          <article
            v-for="option in displayOptions"
            :key="option.id"
            class="surface-card relative flex cursor-pointer gap-3 rounded-card bg-[#F4F5F7] p-2.5 transition dark:bg-zinc-800/80"
            :class="isSelected(option.id) ? 'ring-2 ring-blue-500' : ''"
            @click="openOption(option)"
          >
            <div
              class="relative h-[104px] w-[72px] shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-800"
            >
              <UniLazyImage :src="option.poster" :alt="option.title" />
              <span
                v-if="isSelected(option.id)"
                class="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-pill bg-blue-600 text-white shadow"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" class="h-3 w-3">
                  <path
                    fill-rule="evenodd"
                    d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                    clip-rule="evenodd"
                  />
                </svg>
              </span>
            </div>
            <div class="flex min-w-0 flex-1 flex-col">
              <div class="flex items-start justify-between gap-2">
                <h3 class="line-clamp-2 text-sm font-medium leading-snug text-gray-900 dark:text-zinc-100">
                  {{ option.title }}
                </h3>
                <span
                  v-if="voteCountsVisible"
                  class="shrink-0 rounded-xs bg-blue-50 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-blue-600 dark:bg-blue-950/60 dark:text-blue-300"
                >
                  {{ option.voteCount }} 票
                </span>
              </div>
              <div class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {{ option.airDate || "开播时间待定" }}
              </div>
              <div class="mt-1.5 flex flex-wrap gap-1">
                <span
                  v-for="tag in option.tags.slice(0, 2)"
                  :key="tag"
                  class="rounded-xs bg-black/5 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  {{ tag }}
                </span>
              </div>
              <div class="mt-auto flex items-center justify-end pt-2">
                <button
                  type="button"
                  class="rounded-pill px-3 py-1 text-xs font-medium transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                  :class="
                    isSelected(option.id)
                      ? 'bg-blue-600 text-white'
                      : 'surface-control text-gray-700 dark:text-zinc-200'
                  "
                  :disabled="effectivePhase !== 'open'"
                  @click.stop="toggleOption(option.id)"
                >
                  {{
                    effectivePhase === "upcoming"
                      ? "未开始"
                      : isSelected(option.id)
                        ? "✓ 已选"
                        : "想看"
                  }}
                </button>
              </div>
            </div>
          </article>
        </div>

        <!-- 桌面端多列网格 -->
        <div
          class="mt-4 hidden grid-cols-2 gap-4 sm:grid md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
        >
          <article
            v-for="option in displayOptions"
            :key="option.id"
            class="surface-card relative flex flex-col rounded-card bg-[#F4F5F7] p-2.5 transition dark:bg-zinc-800/80"
            :class="isSelected(option.id) ? 'ring-2 ring-blue-500' : ''"
          >
            <button
              type="button"
              class="relative block aspect-[2/3] w-full overflow-hidden rounded-control bg-gray-100 text-left dark:bg-zinc-800"
              @click="openOption(option)"
            >
              <UniLazyImage :src="option.poster" :alt="option.title" />
              <span
                v-if="isSelected(option.id)"
                class="absolute left-2 top-2 inline-flex items-center gap-1 rounded-pill bg-blue-600 px-2 py-1 text-[11px] font-medium text-white shadow"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" class="h-3 w-3">
                  <path
                    fill-rule="evenodd"
                    d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                    clip-rule="evenodd"
                  />
                </svg>
                已选
              </span>
              <span
                v-if="voteCountsVisible"
                class="absolute bottom-2 right-2 rounded-xs bg-black/65 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-sm"
              >
                {{ option.voteCount }} 票
              </span>
            </button>

            <div class="flex flex-1 flex-col px-0.5 pt-2.5">
              <button type="button" class="text-left" @click="openOption(option)">
                <h3
                  class="line-clamp-2 text-sm font-medium leading-snug text-gray-900 transition hover:text-blue-600 dark:text-zinc-100 dark:hover:text-blue-400"
                >
                  {{ option.title }}
                </h3>
              </button>
              <div class="mt-1 flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
                <span>{{ option.airDate || "开播时间待定" }}</span>
                <span
                  v-if="voteCountsVisible"
                  class="shrink-0 font-semibold tabular-nums text-blue-600 dark:text-blue-400"
                >
                  {{ option.voteCount }} 票
                </span>
              </div>
              <div class="mt-1.5 flex min-h-[20px] flex-wrap gap-1">
                <span
                  v-for="tag in option.tags.slice(0, 2)"
                  :key="tag"
                  class="rounded-xs bg-black/5 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-zinc-300"
                >
                  {{ tag }}
                </span>
                <span
                  v-if="option.tags.length > 2"
                  class="rounded-xs px-1 py-0.5 text-[11px] text-gray-400"
                >
                  +{{ option.tags.length - 2 }}
                </span>
              </div>
              <button
                type="button"
                class="mt-2.5 w-full rounded-control px-3 py-2 text-xs font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                :class="
                  isSelected(option.id)
                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                    : 'surface-control text-gray-700 hover:text-blue-600 dark:text-zinc-200 dark:hover:text-blue-400'
                "
                :disabled="effectivePhase !== 'open'"
                @click="toggleOption(option.id)"
              >
                {{
                  effectivePhase === "upcoming"
                    ? "投票尚未开始"
                    : isSelected(option.id)
                      ? "✓ 已选"
                      : "想看"
                }}
              </button>
            </div>
          </article>
        </div>
      </template>

      <!-- 已截止：纯票数排行模式 -->
      <template v-else>
        <div class="mt-4 space-y-2.5">
          <template v-for="(option, index) in displayOptions" :key="option.id">
            <div
              v-if="detail.poll.plannedCount && index === detail.poll.plannedCount"
              class="flex items-center gap-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400"
            >
              <div class="h-px flex-1 bg-gradient-to-r from-transparent to-blue-500/40"></div>
              <span class="shrink-0 rounded-pill bg-blue-50 px-3 py-1 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
                前 {{ detail.poll.plannedCount }} 名参考线 · 以上为收录参考范围
              </span>
              <div class="h-px flex-1 bg-gradient-to-l from-transparent to-blue-500/40"></div>
            </div>

            <article
              class="flex cursor-pointer items-center gap-3 rounded-card p-3 transition sm:gap-4 sm:p-4"
              :class="
                index < 3
                  ? 'bg-gradient-to-r from-blue-50/80 to-[#F4F5F7] dark:from-blue-950/30 dark:to-zinc-900'
                  : 'surface-card bg-[#F4F5F7] dark:bg-zinc-800/80'
              "
              @click="openOption(option)"
            >
              <div class="flex w-8 shrink-0 justify-center sm:w-10">
                <span
                  v-if="index < 3"
                  class="grid h-8 w-8 place-items-center rounded-pill text-sm font-bold sm:h-9 sm:w-9"
                  :class="rankMedalClass(index)"
                >
                  {{ index + 1 }}
                </span>
                <span
                  v-else
                  class="text-base font-semibold tabular-nums text-gray-400 dark:text-zinc-500"
                >
                  {{ index + 1 }}
                </span>
              </div>

              <div
                class="h-[78px] w-[54px] shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-800 sm:h-[92px] sm:w-[64px]"
              >
                <UniLazyImage :src="option.poster" :alt="option.title" />
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <h3 class="line-clamp-1 text-sm font-semibold text-gray-900 dark:text-zinc-100 sm:text-base">
                    {{ option.title }}
                  </h3>
                  <span
                    v-if="isSelected(option.id)"
                    class="shrink-0 rounded-pill bg-blue-600/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
                  >
                    我投过
                  </span>
                  <span
                    v-if="option.airDate"
                    class="shrink-0 text-xs text-gray-500 dark:text-gray-400"
                  >
                    {{ option.airDate }}
                  </span>
                </div>

                <div class="mt-1.5 hidden flex-wrap gap-1 sm:flex">
                  <span
                    v-for="tag in option.tags.slice(0, 3)"
                    :key="tag"
                    class="rounded-xs bg-black/5 px-1.5 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-zinc-300"
                  >
                    {{ tag }}
                  </span>
                </div>

                <div class="mt-2 flex items-center gap-2.5">
                  <div class="h-1.5 flex-1 overflow-hidden rounded-xs bg-black/5 dark:bg-white/10">
                    <div
                      class="h-full rounded-xs bg-blue-500 transition-all duration-500"
                      :style="{ width: barWidth(option.voteCount ?? 0) }"
                    ></div>
                  </div>
                  <span class="w-10 shrink-0 text-right text-xs tabular-nums text-gray-500 dark:text-gray-400">
                    {{ votePercent(option.voteCount ?? 0) }}%
                  </span>
                </div>
              </div>

              <div class="shrink-0 text-right">
                <div class="text-lg font-bold tabular-nums leading-none text-blue-600 dark:text-blue-400 sm:text-xl">
                  {{ option.voteCount ?? 0 }}
                </div>
                <div class="mt-1 text-[11px] text-gray-500 dark:text-gray-400">票</div>
              </div>
            </article>
          </template>
        </div>
        <p
          v-if="detail.poll.plannedCount && displayOptions.length > 0 && displayOptions.length <= detail.poll.plannedCount"
          class="mt-3 text-center text-xs text-gray-500 dark:text-gray-400"
        >
          当前共 {{ displayOptions.length }} 部候选，均位于前 {{ detail.poll.plannedCount }} 名参考范围内
        </p>
      </template>

      <!-- 底部悬浮操作栏（开放/未开始） -->
      <div
        v-if="effectivePhase !== 'closed'"
        class="pointer-events-none fixed inset-x-0 bottom-[104px] z-40 px-4 lg:bottom-6 lg:left-[84px] lg:px-8"
      >
        <div
          class="pointer-events-auto mx-auto flex max-w-[1180px] items-center gap-2.5 rounded-card border border-black/5 bg-white/95 p-2.5 shadow-lg backdrop-blur dark:border-white/10 dark:bg-zinc-900/95 sm:gap-4 sm:p-3"
        >
          <button
            type="button"
            class="flex min-w-0 shrink-0 items-center gap-2.5 rounded-control px-1.5 py-1 text-left transition hover:bg-black/5 active:scale-[0.98] dark:hover:bg-white/5 sm:px-2"
            @click="selectedModalOpen = true"
          >
            <span
              class="grid h-8 w-8 shrink-0 place-items-center rounded-control bg-blue-50 text-sm font-bold tabular-nums text-blue-600 dark:bg-blue-950/60 dark:text-blue-300"
            >
              {{ selectedIds.length }}
            </span>
            <span class="hidden min-w-0 sm:block">
              <span class="block text-[11px] leading-tight text-gray-500 dark:text-gray-400">
                已选 / 最多可选
              </span>
              <span class="block text-sm font-semibold tabular-nums leading-tight">
                {{ selectedIds.length }} / {{ detail.poll.maxVotes }}
              </span>
            </span>
            <span class="whitespace-nowrap text-xs font-medium sm:hidden">
              已选 {{ selectedIds.length }}/{{ detail.poll.maxVotes }}
            </span>
          </button>

          <div class="min-w-0 flex-1 truncate text-xs">
            <span
              v-if="effectivePhase === 'upcoming'"
              class="text-amber-600 dark:text-amber-400"
            >
              投票尚未开始
            </span>
            <span
              v-else-if="limitWarning"
              class="text-amber-600 dark:text-amber-400"
            >
              {{ limitWarning }}
            </span>
            <span v-else-if="hasVoted" class="hidden text-gray-500 dark:text-gray-400 sm:inline">
              已投票，截止前可随时修改选择与备注
            </span>
            <span v-else class="hidden text-gray-500 dark:text-gray-400 sm:inline">
              选择想看的候选番，最多 {{ detail.poll.maxVotes }} 部
            </span>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <button
              type="button"
              class="relative inline-flex items-center gap-1.5 rounded-control surface-control px-2.5 py-2 text-xs font-medium text-gray-700 transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-200 sm:px-3 sm:text-sm"
              :disabled="effectivePhase !== 'open'"
              @click="openRemarkModal"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" class="h-4 w-4">
                <path d="m5.433 13.917 1.262-3.155A4 4 0 0 1 7.58 9.42l6.92-6.918a2.121 2.121 0 0 1 3 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 0 1-.65-.65Z" />
                <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0 0 10 3H4.75A2.75 2.75 0 0 0 2 5.75v9.5A2.75 2.75 0 0 0 4.75 18h9.5A2.75 2.75 0 0 0 17 15.25V10a.75.75 0 0 0-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5Z" />
              </svg>
              <span class="hidden sm:inline">补充备注</span>
              <span class="sm:hidden">备注</span>
              <span
                v-if="remark"
                class="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-pill bg-blue-500 ring-2 ring-white dark:ring-zinc-900"
              ></span>
            </button>

            <button
              v-if="!loggedIn"
              type="button"
              class="whitespace-nowrap rounded-control bg-blue-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-blue-700 active:scale-95 sm:px-4 sm:text-sm"
              @click="goLogin"
            >
              登录后投票
            </button>
            <button
              v-else
              type="button"
              class="inline-flex min-w-[76px] items-center justify-center gap-1.5 whitespace-nowrap rounded-control bg-blue-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm"
              :disabled="saving || selectedIds.length === 0 || effectivePhase !== 'open'"
              @click="handleSubmit"
            >
              <svg
                v-if="saving"
                viewBox="0 0 24 24"
                fill="none"
                class="h-4 w-4 animate-spin"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.25" stroke-width="3" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
              </svg>
              {{ saving ? "提交中" : hasVoted ? "更新投票" : "提交投票" }}
            </button>
          </div>
        </div>
      </div>
    </template>

    <!-- 候选详情弹窗 -->
    <UniModal
      v-model:show="detailModalOpen"
      :title="detailOption?.title || '候选详情'"
      :subtitle="detailOption?.originalTitle || ''"
      size="xl"
      :max-width="720"
    >
      <div v-if="detailOption" class="flex flex-col gap-4 sm:flex-row sm:gap-5">
        <div
          class="mx-auto h-[180px] w-[120px] shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-800 sm:mx-0 sm:h-[200px] sm:w-[134px]"
        >
          <UniLazyImage :src="detailOption.poster" :alt="detailOption.title" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span
              v-if="voteCountsVisible"
              class="inline-flex items-center rounded-pill bg-blue-600/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-blue-700 dark:bg-blue-400/15 dark:text-blue-300"
            >
              实时得票 {{ detailOption.voteCount }} 票
            </span>
            <span
              v-if="detailOption.airDate"
              class="text-xs text-gray-500 dark:text-gray-400"
            >
              开播 {{ detailOption.airDate }}
            </span>
            <span
              v-if="detailOption.platform"
              class="text-xs text-gray-500 dark:text-gray-400"
            >
              · {{ detailOption.platform }}
            </span>
          </div>
          <div class="mt-3 flex flex-wrap gap-1.5">
            <span
              v-for="tag in detailOption.tags"
              :key="tag"
              class="rounded-xs bg-black/5 px-2 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-zinc-300"
            >
              {{ tag }}
            </span>
          </div>
          <div class="mt-4 rounded-card bg-[#F4F5F7] p-3.5 dark:bg-zinc-800/70">
            <div class="text-xs font-medium text-gray-500 dark:text-gray-400">番剧简介</div>
            <p
              class="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-gray-700 dark:text-gray-200"
            >
              {{ detailOption.summary || "暂无简介，可前往 Bangumi 查看详情。" }}
            </p>
          </div>
        </div>
      </div>
      <template #footer>
        <a
          v-if="detailOption"
          :href="`https://bgm.tv/subject/${detailOption.bgmid}`"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 rounded-control surface-control px-3 py-2 text-sm font-medium text-gray-700 transition active:scale-95 dark:text-zinc-200"
        >
          在 Bangumi 查看
          <svg viewBox="0 0 20 20" fill="currentColor" class="h-3.5 w-3.5 opacity-70">
            <path
              fill-rule="evenodd"
              d="M4.25 5.5a.75.75 0 0 0-.75.75v8.5c0 .414.336.75.75.75h8.5a.75.75 0 0 0 .75-.75v-4a.75.75 0 0 1 1.5 0v4A2.25 2.25 0 0 1 12.75 17h-8.5A2.25 2.25 0 0 1 2 14.75v-8.5A2.25 2.25 0 0 1 4.25 4h5a.75.75 0 0 1 0 1.5h-5Z"
              clip-rule="evenodd"
            />
            <path
              fill-rule="evenodd"
              d="M6.194 12.753a.75.75 0 0 0 1.06.053L16.5 4.44v2.81a.75.75 0 0 0 1.5 0v-4.5a.75.75 0 0 0-.75-.75h-4.5a.75.75 0 0 0 0 1.5h2.553l-9.056 8.194a.75.75 0 0 0-.053 1.06Z"
              clip-rule="evenodd"
            />
          </svg>
        </a>
        <span v-else></span>
        <button
          v-if="detailOption && effectivePhase === 'open'"
          type="button"
          class="rounded-control px-4 py-2 text-sm font-medium transition active:scale-95"
          :class="
            isSelected(detailOption.id)
              ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300'
              : 'bg-blue-600 text-white hover:bg-blue-700'
          "
          @click="toggleOption(detailOption.id)"
        >
          {{ isSelected(detailOption.id) ? "取消选择" : "选择这部" }}
        </button>
        <span
          v-else-if="detailOption && effectivePhase === 'upcoming'"
          class="rounded-control bg-[#F0F1F3] px-4 py-2 text-sm text-gray-500 dark:bg-zinc-800 dark:text-gray-400"
        >
          投票尚未开始
        </span>
        <span
          v-else-if="detailOption && effectivePhase === 'closed'"
          class="rounded-control bg-[#F0F1F3] px-4 py-2 text-sm text-gray-500 dark:bg-zinc-800 dark:text-gray-400"
        >
          投票已截止
        </span>
      </template>
    </UniModal>

    <!-- 已选番剧弹窗 -->
    <UniModal
      v-model:show="selectedModalOpen"
      :title="`我的已选（${selectedIds.length} / ${detail?.poll.maxVotes ?? 0}）`"
      subtitle="点击移除可以取消选择，提交前不会生效"
      size="lg"
    >
      <div v-if="selectedOptions.length === 0" class="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
        还没有选择任何候选番，去列表里挑几部想看的吧。
      </div>
      <div v-else class="space-y-2">
        <div
          v-for="option in selectedOptions"
          :key="option.id"
          class="flex items-center gap-3 rounded-card bg-[#F4F5F7] p-2.5 dark:bg-zinc-800/70"
        >
          <div class="h-[60px] w-[42px] shrink-0 overflow-hidden rounded-control bg-gray-100 dark:bg-zinc-700">
            <UniLazyImage :src="option.poster" :alt="option.title" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="line-clamp-1 text-sm font-medium">{{ option.title }}</div>
            <div class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              {{ option.airDate || "开播时间待定" }}
              <template v-if="voteCountsVisible"> · {{ option.voteCount }} 票</template>
            </div>
          </div>
          <button
            v-if="effectivePhase === 'open'"
            type="button"
            class="shrink-0 rounded-pill surface-control px-3 py-1.5 text-xs font-medium text-gray-600 transition active:scale-95 dark:text-zinc-200"
            @click="toggleOption(option.id)"
          >
            移除
          </button>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="rounded-control bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 active:scale-95"
          @click="selectedModalOpen = false"
        >
          完成
        </button>
      </template>
    </UniModal>

    <!-- 补充备注弹窗 -->
    <UniModal
      v-model:show="remarkModalOpen"
      title="补充备注"
      subtitle="可以写一句应援理由或补充说明，截止前可随时修改"
      size="lg"
    >
      <textarea
        v-model="remarkDraft"
        rows="6"
        maxlength="500"
        placeholder="例如：这部 PV 质量很高，期待值拉满…（选填，所有用户可见）"
        class="w-full resize-none rounded-control border-0 bg-[#F4F5F7] p-3 text-sm leading-relaxed text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-zinc-800 dark:text-zinc-100"
      ></textarea>
      <div class="mt-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
        <span>选填，请文明发言</span>
        <span class="tabular-nums">{{ remarkLength }} / {{ VOTE_MAX_REMARK_LENGTH }}</span>
      </div>
      <template #footer>
        <button
          type="button"
          class="rounded-control surface-control px-4 py-2 text-sm font-medium text-gray-700 transition active:scale-95 dark:text-zinc-200"
          @click="remarkModalOpen = false"
        >
          取消
        </button>
        <button
          type="button"
          class="rounded-control bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 active:scale-95"
          @click="saveRemark"
        >
          保存备注
        </button>
      </template>
    </UniModal>
  </div>
</template>

<script lang="ts" setup>
import type {
  VoteFilterInput,
  VoteOption,
  VotePhase,
  VotePollDetailData,
  VotePollListItem,
  VoteSortMode,
  VoteSubmitResult,
} from "@lavaanime/shared";
import {
  VOTE_MAX_REMARK_LENGTH,
  canExposeVoteCounts,
  extractVoteTags,
  filterVoteOptions,
  formatVoteRemaining,
  rankVoteOptions,
  resolveVotePhase,
  seasonNameOfMonth,
  sortVoteOptions,
  toggleVoteSelection,
} from "@lavaanime/shared";
import dayjs from "dayjs";
import { getToken } from "~/utils/token";

const route = useRoute();
const router = useRouter();
const message = useMessage();

const detail = ref<VotePollDetailData | null>(null);
const polls = ref<VotePollListItem[]>([]);
const loading = ref(true);
const loadError = ref("");
const now = ref(Date.now());
const loggedIn = ref(false);

const selectedIds = ref<number[]>([]);
const savedIds = ref<number[]>([]);
const remark = ref("");
const savedRemark = ref("");
const remarkDraft = ref("");
const saving = ref(false);

const query = ref("");
const sortMode = ref<VoteSortMode>("airDate");
const filterMode = ref<"all" | "selected" | "tag">("all");
const activeTag = ref<string | null>(null);
const limitWarning = ref("");

const detailModalOpen = ref(false);
const detailOptionId = ref<number | null>(null);
const selectedModalOpen = ref(false);
const remarkModalOpen = ref(false);

let clockTimer: ReturnType<typeof setInterval> | null = null;
let limitTimer: ReturnType<typeof setTimeout> | null = null;

const routePollId = computed<number | undefined>(() => {
  const raw = Array.isArray(route.params.id) ? route.params.id[0] : route.params.id;
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : undefined;
});

const effectivePhase = computed<VotePhase>(() => {
  if (!detail.value) return "upcoming";
  return resolveVotePhase(detail.value.poll, now.value);
});

const voteCountsVisible = computed(() =>
  canExposeVoteCounts({
    phase: effectivePhase.value,
    showLiveVotes: detail.value?.poll.showLiveVotes ?? true,
  })
);

const phaseText = computed(() => {
  if (effectivePhase.value === "open") return "投票进行中";
  if (effectivePhase.value === "upcoming") return "即将开始";
  return "已截止";
});

const phaseBadgeClass = computed(() => {
  if (effectivePhase.value === "open") {
    return "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
  }
  if (effectivePhase.value === "upcoming") {
    return "bg-amber-500/10 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300";
  }
  return "bg-zinc-500/10 text-zinc-600 dark:bg-zinc-400/15 dark:text-zinc-300";
});

const countdownText = computed(() => {
  if (!detail.value) return "";
  const poll = detail.value.poll;
  if (effectivePhase.value === "open") {
    return `截止倒计时：${formatVoteRemaining(poll.endTime, now.value)}`;
  }
  if (effectivePhase.value === "upcoming") {
    return `开始倒计时：${formatVoteRemaining(poll.startTime, now.value)}`;
  }
  return "投票已截止";
});

const hasVoted = computed(() => savedIds.value.length > 0);

const switcherPolls = computed(() => {
  const list = [...polls.value];
  if (detail.value && !list.some((item) => item.id === detail.value!.poll.id)) {
    const poll = detail.value.poll;
    list.unshift({
      id: poll.id,
      title: poll.title,
      seasonYear: poll.seasonYear,
      seasonMonth: poll.seasonMonth,
      phase: effectivePhase.value,
      status: poll.status,
      startTime: poll.startTime,
      endTime: poll.endTime,
      maxVotes: poll.maxVotes,
      plannedCount: poll.plannedCount,
      optionCount: detail.value.options.length,
      totalVoters: detail.value.totalVoters,
      showLiveVotes: poll.showLiveVotes,
    });
  }
  return list;
});

const hotTags = computed(() =>
  detail.value ? extractVoteTags(detail.value.options, 10) : []
);

const filterInput = computed<VoteFilterInput>(() => ({
  query: query.value,
  onlySelected: filterMode.value === "selected",
  tag: filterMode.value === "tag" ? activeTag.value : null,
  selectedIds: selectedIds.value,
}));

const displayOptions = computed<VoteOption[]>(() => {
  const options = detail.value?.options ?? [];
  const filtered = filterVoteOptions(options, filterInput.value);
  if (effectivePhase.value === "closed") return rankVoteOptions(filtered);
  return sortVoteOptions(
    filtered,
    voteCountsVisible.value ? sortMode.value : "airDate"
  );
});

const totalVoteSum = computed(() =>
  (detail.value?.options ?? []).reduce(
    (sum, option) => sum + (option.voteCount ?? 0),
    0
  )
);

const detailOption = computed<VoteOption | null>(
  () => detail.value?.options.find((option) => option.id === detailOptionId.value) ?? null
);

const selectedOptions = computed<VoteOption[]>(() => {
  if (!detail.value) return [];
  const map = new Map(detail.value.options.map((option) => [option.id, option]));
  return selectedIds.value
    .map((id) => map.get(id))
    .filter((option): option is VoteOption => Boolean(option));
});

const remarkLength = computed(() => [...remarkDraft.value].length);

function seasonName(month: number) {
  return seasonNameOfMonth(month);
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD HH:mm") : "—";
}

function sameIds(a: number[], b: number[]) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

function isSelected(optionId: number) {
  return selectedIds.value.includes(optionId);
}

function rankMedalClass(index: number) {
  if (index === 0) {
    return "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300";
  }
  if (index === 1) {
    return "bg-slate-200 text-slate-700 dark:bg-zinc-500/40 dark:text-zinc-100";
  }
  return "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300";
}

function votePercent(votes: number) {
  if (!totalVoteSum.value) return 0;
  return Math.round((votes / totalVoteSum.value) * 100);
}

function barWidth(votes: number) {
  if (!totalVoteSum.value || votes <= 0) return "0%";
  return `${Math.max(2, (votes / totalVoteSum.value) * 100)}%`;
}

function setFilterAll() {
  filterMode.value = "all";
  activeTag.value = null;
}

function setFilterSelected() {
  filterMode.value = filterMode.value === "selected" ? "all" : "selected";
  activeTag.value = null;
}

function toggleTag(tag: string) {
  if (filterMode.value === "tag" && activeTag.value === tag) {
    filterMode.value = "all";
    activeTag.value = null;
    return;
  }
  filterMode.value = "tag";
  activeTag.value = tag;
}

function resetFilters() {
  query.value = "";
  filterMode.value = "all";
  activeTag.value = null;
}

function showLimitWarning() {
  if (!detail.value) return;
  const text = `已选满 ${detail.value.poll.maxVotes} 部，可先取消一部再选`;
  limitWarning.value = text;
  message.warning(text);
  if (limitTimer) clearTimeout(limitTimer);
  limitTimer = setTimeout(() => {
    limitWarning.value = "";
  }, 4000);
}

function toggleOption(optionId: number) {
  if (!detail.value) return;
  if (effectivePhase.value === "upcoming") {
    message.info("投票尚未开始");
    return;
  }
  if (effectivePhase.value !== "open") {
    message.warning("投票已截止，无法再修改选择");
    return;
  }
  const result = toggleVoteSelection(
    selectedIds.value,
    optionId,
    detail.value.poll.maxVotes
  );
  if (result.limitReached) {
    showLimitWarning();
    return;
  }
  limitWarning.value = "";
  selectedIds.value = result.ids;
}

function openOption(option: VoteOption) {
  detailOptionId.value = option.id;
  detailModalOpen.value = true;
}

function openRemarkModal() {
  remarkDraft.value = remark.value;
  remarkModalOpen.value = true;
}

function saveRemark() {
  const next = remarkDraft.value.trim();
  if ([...next].length > VOTE_MAX_REMARK_LENGTH) {
    message.warning(`备注不能超过 ${VOTE_MAX_REMARK_LENGTH} 字`);
    return;
  }
  remark.value = next;
  remarkModalOpen.value = false;
  message.success(
    hasVoted.value ? "备注已保存，点击「更新投票」后生效" : "备注已保存，提交投票时一并生效"
  );
}

function goLogin() {
  router.push({
    path: "/auth/login",
    query: { redirect: route.fullPath },
  });
}

async function handleSubmit() {
  if (!detail.value) return;
  if (!loggedIn.value) {
    goLogin();
    return;
  }
  if (effectivePhase.value === "upcoming") {
    message.warning("投票尚未开始");
    return;
  }
  if (effectivePhase.value !== "open") {
    message.warning("投票已截止");
    return;
  }
  if (selectedIds.value.length === 0) {
    message.warning("请至少选择 1 部新番");
    return;
  }

  const wasVoted = hasVoted.value;
  const dirty =
    !sameIds(selectedIds.value, savedIds.value) ||
    remark.value.trim() !== savedRemark.value.trim();

  saving.value = true;
  try {
    const response = await api.post(
      "/v2/vote/submit",
      {
        pollId: detail.value.poll.id,
        optionIds: selectedIds.value,
        remark: remark.value,
      },
      { noCatch: true } as any
    );
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "提交失败");
    }
    const data = response.data.data as VoteSubmitResult;
    selectedIds.value = [...data.myOptionIds];
    savedIds.value = [...data.myOptionIds];
    remark.value = data.myRemark ?? "";
    savedRemark.value = remark.value;
    detail.value.totalVoters = data.totalVoters;
    detail.value.poll.showLiveVotes = data.showLiveVotes;
    detail.value.showLiveVotes = data.showLiveVotes;
    if (data.voteCounts) {
      for (const option of detail.value.options) {
        const nextCount = data.voteCounts[option.id];
        if (typeof nextCount === "number") option.voteCount = nextCount;
      }
    } else {
      for (const option of detail.value.options) option.voteCount = null;
    }
    if (wasVoted) {
      message.success(dirty ? "投票已更新" : "已同步最新投票状态");
    } else {
      message.success("投票成功");
    }
    void loadPolls();
  } catch (error: any) {
    const text = error?.response?.data?.message || error?.message || "提交失败，请稍后重试";
    message.error(text);
    if (text.includes("截止") || text.includes("尚未开始")) {
      void loadDetail({ silent: true });
    }
  } finally {
    saving.value = false;
  }
}

async function loadPolls() {
  try {
    const response = await api.get("/v2/vote/list", { noCatch: true } as any);
    if (response.data?.code === 200) {
      polls.value = (response.data.data ?? []) as VotePollListItem[];
    }
  } catch {
    // 期次列表加载失败不影响当前投票页
  }
}

async function loadDetail(options: { silent?: boolean } = {}) {
  if (!options.silent) {
    loading.value = true;
    loadError.value = "";
  }
  try {
    const response = await api.get("/v2/vote/detail", {
      params: routePollId.value ? { id: routePollId.value } : {},
      noCatch: true,
    } as any);
    if (response.data?.code !== 200) {
      throw new Error(response.data?.message || "加载投票失败");
    }
    const data = response.data.data as VotePollDetailData;
    detail.value = data;
    selectedIds.value = [...data.myOptionIds];
    savedIds.value = [...data.myOptionIds];
    remark.value = data.myRemark ?? "";
    savedRemark.value = data.myRemark ?? "";
    const phase = resolveVotePhase(data.poll, Date.now());
    if (phase === "closed") {
      sortMode.value = "votes";
    } else if (
      !canExposeVoteCounts({ phase, showLiveVotes: data.poll.showLiveVotes })
    ) {
      sortMode.value = "airDate";
    }
    loadError.value = "";
  } catch (error: any) {
    if (!options.silent) {
      detail.value = null;
      loadError.value =
        error?.response?.data?.message || error?.message || "投票期次加载失败";
    }
  } finally {
    if (!options.silent) loading.value = false;
  }
}

function switchPoll(id: number) {
  if (!detail.value || id === detail.value.poll.id) return;
  router.push(`/vote/${id}`);
}

watch(
  () => route.params.id,
  () => {
    resetFilters();
    detailModalOpen.value = false;
    selectedModalOpen.value = false;
    remarkModalOpen.value = false;
    void loadDetail();
  }
);

watch(effectivePhase, (phase, previous) => {
  if (phase === "closed") {
    sortMode.value = "votes";
    if (previous && previous !== "closed" && detail.value) {
      void loadDetail({ silent: true });
    }
  }
});

watch(voteCountsVisible, (visible) => {
  if (!visible) sortMode.value = "airDate";
});

onMounted(() => {
  loggedIn.value = Boolean(getToken());
  now.value = Date.now();
  clockTimer = setInterval(() => {
    now.value = Date.now();
  }, 1000);
  void loadPolls();
  void loadDetail();
});

onBeforeUnmount(() => {
  if (clockTimer) clearInterval(clockTimer);
  if (limitTimer) clearTimeout(limitTimer);
});

useHead({
  title: computed(() => detail.value?.poll.title || "新番收录投票"),
});
</script>
