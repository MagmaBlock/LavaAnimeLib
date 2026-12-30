import type { AddressInfo } from "net";

import app from "./app.js";
import { log } from "./common/tools/logger.js";
import { startBangumiCacheScheduler } from "./services/v2/bangumi/cache.js";
import { refreshDanmakuSettings } from "./services/v2/anime/danmaku-settings.js";
import { bootstrapFirstAdmin } from "./tasks/v2/bootstrap.js";

process.on("unhandledRejection", (reason) => {
  log.error(reason, "Unhandled rejection");
});

await bootstrapFirstAdmin();
// 弹幕凭证存于 settings 表，启动时注入一次，管理员保存后即时生效
await refreshDanmakuSettings(true).catch((error) => {
  log.warn(error, "读取弹幕设置失败，弹幕功能将视为未配置");
});

const server = app.listen(8090, () => {
  const address = server.address() as AddressInfo;
  log.info("服务器已在 %s:%s 上启动", address.address, address.port);
  startBangumiCacheScheduler();
});
