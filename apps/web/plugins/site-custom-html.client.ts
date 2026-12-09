import { injectSiteCustomHtml } from "~/utils/site-custom-html";

interface SiteSettingResponse {
  data?: unknown;
}

export default defineNuxtPlugin(() => {
  void (async () => {
    try {
      const baseURL = useRuntimeConfig().public.apiBaseUrl;
      const response = await $fetch<SiteSettingResponse>("/v2/site/setting/get", {
        baseURL: baseURL || undefined,
        query: { key: "siteCustomHtml" },
      });
      if (typeof response.data === "string") {
        injectSiteCustomHtml(response.data);
      }
    } catch {
      // 读取失败时静默降级，页面渲染不依赖该设置。
    }
  })();
});
