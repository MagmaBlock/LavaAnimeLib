<template>
  <NCollapseTransition :show="visible">
    <div class="flex items-center gap-2 flex-nowrap">
      <NSwitch v-model:value="danmaku.enabled" />
      <Icon name="material-symbols:forum-outline" class="w-6 h-6 shrink-0" />
      <NSelect
        v-model:show="isMenuOpen"
        size="small"
        class="truncate"
        :value="selectedKey"
        :options="poolOptions"
        :loading="danmaku.poolsLoading"
        :placeholder="statusText || '选择弹幕池'"
        :consistent-menu-width="false"
        :dropdown-props="{ trigger: 'click', showArrow: true }"
        @update:value="handleSelect"
      >
        <template #empty>
          <div class="px-3 py-2 text-xs text-gray-500">
            {{ danmaku.poolsLoading ? "正在查询弹幕池…" : "没有可用的弹幕池" }}
          </div>
        </template>
        <template #action>
          <div class="flex flex-col gap-2">
            <NInput
              v-model:value="danmaku.keyword"
              size="small"
              clearable
              placeholder="搜索番剧名（弹弹play）"
              @keyup.enter="danmaku.loadPools(danmaku.keyword)"
            >
              <template #prefix>
                <Icon name="material-symbols:search" class="w-4 h-4" />
              </template>
            </NInput>
            <div class="flex gap-2">
              <NButton size="small" :loading="danmaku.poolsLoading" @click="danmaku.loadPools(danmaku.keyword)">
                <template #icon>
                  <Icon name="material-symbols:search" class="w-5 h-5" />
                </template>
                搜索
              </NButton>
              <NButton size="small" @click="danmaku.autoMatch()">
                <template #icon>
                  <Icon name="material-symbols:autorenew" class="w-5 h-5" />
                </template>
                重新自动匹配
              </NButton>
            </div>
            <div class="text-xs text-gray-500 leading-relaxed">
              弹幕来自弹弹play，按 Bangumi 关联自动匹配。手动选择仅在自动匹配结果不理想时需要。
            </div>
          </div>
        </template>
      </NSelect>
      <span
        v-if="statusText"
        class="hidden md:inline text-xs text-gray-500 truncate max-w-[16rem]"
      >{{ statusText }}</span>
      <NPopover trigger="hover">
        <template #trigger>
          <Icon
            name="material-symbols:help-outline"
            class="w-5 h-5 shrink-0 text-gray-400"
          />
        </template>
        <NAlert type="info" class="max-w-xs">
          弹幕来源为弹弹play，仅支持有 Bangumi 关联的番剧。打开播放后会自动匹配弹幕池，匹配失败不影响正常播放；也可以在这里手动切换弹幕池。<br />
          弹幕透明度、字号、速度与显示区域可在播放器控制栏的弹幕设置中调整。
        </NAlert>
      </NPopover>
    </div>
  </NCollapseTransition>
</template>

<script setup lang="ts">
import type { SelectOption } from "naive-ui";
import type { AnimeStore } from "~/composables/anime";
import type { DanmakuStore } from "~/composables/danmaku";

const props = defineProps<{
  anime: AnimeStore;
  danmaku: DanmakuStore;
}>();

const isMenuOpen = ref(false);

/** 仅对配置了弹幕源且有 Bangumi 关联的番剧展示 */
const visible = computed(
  () => props.anime.bgmID != null && props.danmaku.state.configured
);

const statusText = computed(() => {
  const { status, reason, pool, commentCount, errorMessage } = props.danmaku.state;
  switch (status) {
    case "matching":
      return "匹配弹幕池中…";
    case "ready":
      return pool
        ? `${pool.animeTitle} 第${pool.episodeNumber}话 · ${commentCount} 条`
        : "";
    case "unavailable":
      return {
        no_bangumi: "该番剧没有 Bangumi 关联",
        not_matched: "未找到匹配的弹幕池",
        episode_not_found: "未找到对应剧集",
        upstream_error: "弹幕源暂不可用",
        not_configured: "弹幕功能未启用",
      }[reason ?? "not_matched"];
    case "error":
      return errorMessage
        ? `弹幕加载失败：${errorMessage}`
        : "弹幕加载失败，可点击重新自动匹配";
    default:
      return "";
  }
});

const selectedKey = computed(() => {
  const pool = props.danmaku.state.pool;
  return pool ? `${pool.animeId}:${pool.episodeId}` : null;
});

/** 剧集标题通常已含"第N话"，避免重复前缀 */
function episodeLabel(number: string, title: string) {
  const trimmed = (title ?? "").trim();
  if (trimmed.startsWith("第")) return trimmed;
  return `第${number}话 ${trimmed}`.trim();
}

const poolOptions = computed<SelectOption[]>(() => {
  const groups: SelectOption[] = props.danmaku.pools.map((pool) => ({
    type: "group" as const,
    label: pool.matched ? `${pool.animeTitle}（已匹配）` : pool.animeTitle,
    key: pool.animeId,
    children: pool.episodes.map((episode) => ({
      label: episodeLabel(episode.episodeNumber, episode.episodeTitle),
      value: `${pool.animeId}:${episode.episodeId}`,
    })),
  }));

  // 自动匹配完成但候选列表尚未展开时，补一个占位选项，避免下拉框显示原始解析值
  const current = props.danmaku.state.pool;
  if (
    current &&
    !props.danmaku.pools.some((pool) => pool.animeId === current.animeId)
  ) {
    groups.unshift({
      type: "group" as const,
      label: `${current.animeTitle}（自动匹配）`,
      key: current.animeId,
      children: [
        {
          label: episodeLabel(current.episodeNumber, current.episodeTitle),
          value: `${current.animeId}:${current.episodeId}`,
        },
      ],
    });
  }

  return groups;
});

// 二级菜单首次展开时按需加载候选弹幕池
watch(isMenuOpen, (open) => {
  if (open && props.danmaku.pools.length === 0 && !props.danmaku.poolsLoading) {
    props.danmaku.loadPools();
  }
});

function handleSelect(value: string) {
  const [animeId, episodeId] = String(value).split(":");
  const pool = props.danmaku.pools.find((item) => item.animeId === animeId);
  if (!pool) return;
  props.danmaku.selectPool(pool, episodeId);
}
</script>
