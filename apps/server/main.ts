import type { AddressInfo } from "net";

import app from "./app.js";
import config from "./common/env.js";
import { log } from "./common/tools/logger.js";
import { startBangumiCacheScheduler } from "./services/v2/bangumi/cache.js";
import { refreshDanmakuSettings } from "./services/v2/anime/danmaku-settings.js";
import { bootstrapFirstAdmin } from "./tasks/v2/bootstrap.js";
import { startEmailCodeCleanupScheduler } from "./services/v2/user/email-code.js";
import { startFileProbeDripScheduler } from "./services/v2/anime/file-probe-jobs.js";
import { startPresenceSweeper } from "./services/v2/presence/scheduler.js";
import { startPresenceSnapshotScheduler } from "./services/v2/presence/history.js";

process.on("unhandledRejection", (reason) => {
  log.error(reason, "Unhandled rejection");
});

await bootstrapFirstAdmin();
await refreshDanmakuSettings(true).catch((error) => {
  log.warn(error, "读取弹幕源设置失败，弹幕功能将视为未配置");
});
startEmailCodeCleanupScheduler();

const server = app.listen(config.server.port, () => {
  const address = server.address() as AddressInfo;
  log.info("服务器已在 %s:%s 上启动", address.address, address.port);
  startBangumiCacheScheduler();
  startFileProbeDripScheduler();
  startPresenceSweeper();
  startPresenceSnapshotScheduler();
});
