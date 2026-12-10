const mailEnabled = ref(false);
const loaded = ref(false);
let fetchedAt = 0;
let pending: Promise<boolean> | null = null;

/**
 * 站点是否开启了邮件服务。登录页、忘记密码页、个人中心都要判断，
 * 模块级缓存 60 秒，避免一个页面来回跳转时重复请求。
 */
async function loadMailStatus(force = false): Promise<boolean> {
  if (!force && loaded.value && Date.now() - fetchedAt < 60_000) {
    return mailEnabled.value;
  }
  if (pending) return pending;

  pending = api
    .get("/v2/site/mail/status", { noCatch: true } as any)
    .then((response) => {
      mailEnabled.value = response.data?.data?.enabled === true;
      return mailEnabled.value;
    })
    .catch(() => {
      mailEnabled.value = false;
      return false;
    })
    .finally(() => {
      loaded.value = true;
      fetchedAt = Date.now();
      pending = null;
    });

  return pending;
}

export function useMailStatus() {
  return reactive({ mailEnabled, loaded, loadMailStatus });
}
