/**
 * 验证码重发倒计时。秒数来自后端 429 的 retryAfter，默认 60 秒。
 * 组件卸载时自动清理，避免计时器在后台页面里空转。
 */
export function useResendCountdown() {
  const seconds = ref(0);
  let timer: ReturnType<typeof setInterval> | null = null;

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    seconds.value = 0;
  }

  function start(value = 60) {
    stop();
    seconds.value = Math.max(1, Math.ceil(value));
    timer = setInterval(() => {
      seconds.value -= 1;
      if (seconds.value <= 0) stop();
    }, 1000);
  }

  onUnmounted(stop);

  return reactive({ seconds, start, stop });
}
