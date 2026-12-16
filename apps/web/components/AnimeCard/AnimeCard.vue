<script setup>
const props = defineProps({
  anime: { type: Object },
  surface: { type: Boolean, default: false },
});

const showMenu = ref(false);

const handleMenu = (event) => {
  event.preventDefault();
  if (!showMenu.value) {
    showMenu.value = true;
  }
};

const posterUrl = computed(() => {
  return props.anime?.images?.poster ?? props.anime?.images?.medium ?? null;
});
</script>

<template>
  <!-- 卡片 -->
  <div
    :class="[
      'relative select-none overflow-hidden transition ease-out',
      surface
        ? 'surface-card rounded-xl bg-[#F4F5F7] p-1.5 hover:bg-[#ECEEF1] dark:bg-zinc-800/80 dark:hover:bg-zinc-800'
        : 'box-content rounded-md border-2 border-white/0 hover:border-2 hover:border-blue-600 hover:lg:brightness-90',
    ]"
    @contextmenu="handleMenu"
  >
    <div class="surface-placeholder absolute h-full w-full dark:bg-gray-500"></div>

    <!-- 上半：海报 + 标题 -->
    <div
      :class="[
        'relative cursor-pointer overflow-hidden',
        surface ? 'rounded-lg' : '',
      ]"
    >
      <NuxtLink :to="{ name: 'anime-la', params: { la: anime?.id } }">
        <!-- 图片容器 -->
        <div class="aspect-w-2 aspect-h-3 overflow-hidden">
          <div v-if="posterUrl" class="absolute inset-0">
            <UniLazyImage :src="posterUrl" alt="封面图片" />
          </div>
          <!-- 已删除：纯色 + 文字标识 -->
          <div
            v-else-if="anime?.deleted"
            class="absolute inset-0 grid place-items-center bg-gray-300 dark:bg-zinc-600"
            role="img"
            aria-label="封面已删除"
          >
            <span class="text-xs font-medium text-gray-500 dark:text-gray-200">
              已删除
            </span>
          </div>
          <!-- 加载中 / 无封面：纯色骨架屏 -->
          <div
            v-else
            class="absolute inset-0 bg-gray-200 dark:bg-zinc-700"
            role="img"
            aria-label="封面加载中"
          ></div>
        </div>
        <!-- 标题 -->
        <div
          class="absolute inset-x-0 bottom-0 grid h-24 items-end break-all bg-gradient-to-b from-transparent to-black/75 px-3 py-3 text-[13px] text-white font-semibold"
        >
          <NEllipsis :line-clamp="2" expand-trigger="hover">
            {{ anime?.title || "..." }}
            <!-- Special Tags -->
            <div
              v-if="anime?.type?.bdrip"
              class="ml-0.5 inline-block rounded px-1.5 text-xs font-medium bg-blue-400 bg-opacity-50 backdrop-blur-sm"
            >
              BD
            </div>
            <div
              v-if="anime?.type?.nsfw"
              class="ml-0.5 inline-block rounded px-1.5 text-xs font-medium bg-yellow-300 bg-opacity-50 backdrop-blur-sm"
            >
              NSFW
            </div>
          </NEllipsis>
        </div>
        <!-- 额外 Tag -->
        <span
          class="absolute top-1 right-1 bg-blue-600 backdrop-blur bg-opacity-60 text-white text-xs font-semibold rounded px-1.5 py-0.5"
          v-if="anime?.relation"
        >
          {{ anime.relation }}
        </span>
      </NuxtLink>
    </div>

    <!-- 信息区 -->
    <div
      :class="['relative h-8', surface ? '' : 'dark:bg-zinc-700']"
    >
      <div class="flex h-full">
        <div class="grid basis-3/4 pl-3">
          <div class="flex place-items-center gap-x-[3px]">
            <Icon name="bi:play-btn" size="15" />
            <div v-if="anime?.views">
              {{
                anime?.views > 9999
                  ? (anime.views / 10000).toFixed(2) + "万"
                  : anime?.views
              }}
            </div>
          </div>
        </div>
        <div class="grid basis-1/4 place-items-center">
          <!-- 菜单 -->
          <ContainerMenuLarge v-model:show="showMenu" v-if="anime?.id">
            <template #trigger>
              <div
                class="grid place-items-center cursor-pointer rounded p-1.5 hover:bg-black/20"
              >
                <Icon name="bi:list" />
              </div>
            </template>
            <AnimeCardMenu :anime="anime" />
          </ContainerMenuLarge>
        </div>
      </div>
    </div>
  </div>
</template>
