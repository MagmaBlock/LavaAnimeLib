<template>
  <button
    type="button"
    class="nav-back-btn grid h-10 w-10 shrink-0 place-items-center rounded-pill pointer-events-auto"
    :class="
      variant === 'overlay'
        ? 'glass-player-back-btn nav-back-btn--overlay'
        : 'glass-circle-btn nav-back-btn--surface'
    "
    :aria-label="ariaLabel"
    @click.stop="handleBack"
  >
    <Icon
      name="material-symbols:chevron-left"
      size="24"
      class="-ml-0.5"
    ></Icon>
  </button>
</template>

<script setup lang="ts">
/**
 * 全站唯一公共圆形返回按钮（40px 磨砂圆钮 + 安全返回）。
 * - surface：常规顶栏 / 登录流程等浅/深表面磨砂款；
 * - overlay：播放页视频画面之上的深色透底磨砂款。
 * 返回规则统一走 useSafeBack（站内上一页正常 back，直达/异常来源 replace 到兜底）。
 */
const props = withDefaults(
  defineProps<{
    fallback?: string;
    back?: string;
    alwaysFallback?: boolean;
    variant?: "surface" | "overlay";
    ariaLabel?: string;
  }>(),
  {
    fallback: "/",
    back: undefined,
    alwaysFallback: false,
    variant: "surface",
    ariaLabel: "返回",
  },
);

const emits = defineEmits<{ back: [] }>();
const router = useRouter();
const { back: safeBack } = useSafeBack();

const handleBack = () => {
  emits("back");
  if (props.back) {
    router.push(props.back);
    return;
  }
  safeBack(props.fallback, props.alwaysFallback);
};
</script>