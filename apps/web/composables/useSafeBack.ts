import { resolveBackAction } from "~/utils/mobile-nav";

/**
 * 统一安全返回：有站内上一页时正常退回，否则替换到兜底路由（不跳站外、不回登录页打转）。
 */
export function useSafeBack() {
  const router = useRouter();
  const route = useRoute();

  function back(fallback: string = "/", alwaysFallback = false) {
    const historyBack =
      typeof window !== "undefined" ? window.history?.state?.back : null;
    const action = resolveBackAction({
      historyBack,
      fallback,
      currentPath: route.path,
      alwaysFallback,
    });
    if (action.type === "back") {
      router.back();
    } else {
      router.replace(action.to);
    }
  }

  return { back };
}
