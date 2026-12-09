import type { AddressInfo } from "net";

import app from "./app.js";
import config from "./common/env.js";
import { log } from "./common/tools/logger.js";
import { startBangumiCacheScheduler } from "./services/v2/bangumi/cache.js";
import { bootstrapFirstAdmin } from "./tasks/v2/bootstrap.js";

process.on("unhandledRejection", (reason) => {
  log.error(reason, "Unhandled rejection");
});

await bootstrapFirstAdmin();

const server = app.listen(config.server.port, () => {
  const address = server.address() as AddressInfo;
  log.info("服务器已在 %s:%s 上启动", address.address, address.port);
  startBangumiCacheScheduler();
});
