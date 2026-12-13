/**
 * 从 localStorage 读取登录 token。
 * 放在 utils 里而不是 composables/api.ts，是为了让客户端插件可以安全地静态引用，
 * 避免把 api.ts 顶层 useRuntimeConfig() 拖进应用入口（会在 Nuxt 实例创建前执行）。
 */
export function getToken(): string | undefined {
  if (typeof localStorage === "undefined") return undefined;
  const raw = localStorage.getItem("token");
  if (!raw) return undefined;

  try {
    const token = JSON.parse(raw) as { expirationTime: string; value: string };
    if (new Date(token.expirationTime) > new Date()) return token.value;
  } catch {
    return undefined;
  }
}
