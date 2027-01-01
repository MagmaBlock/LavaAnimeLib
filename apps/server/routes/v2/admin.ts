import { Router } from "express";
import { getAllValidCodes } from "../../controllers/v2/admin/invite/valid-codes.js";
import { deleteCodes } from "../../controllers/v2/admin/invite/delete-codes.js";
import { listAdminInviteCodesController } from "../../controllers/v2/admin/invite/list.js";
import { revokeInviteCodesController } from "../../controllers/v2/admin/invite/revoke.js";
import {
  getInviteSettingsController,
  updateInviteSettingsController,
} from "../../controllers/v2/admin/invite/settings.js";
import { getAdminStats } from "../../controllers/v2/admin/stats.js";
import {
  getDanmakuSettingsController,
  testDanmakuSettingsController,
  updateDanmakuSettingsController,
} from "../../controllers/v2/admin/danmaku/settings.js";
import { getPresenceSummaryController } from "../../controllers/v2/admin/presence/summary.js";
import { getPresenceUsersController } from "../../controllers/v2/admin/presence/users.js";
import { getPresenceHistoryController } from "../../controllers/v2/admin/presence/history.js";
import { getAllDrives } from "../../controllers/v2/admin/drive/all.js";
import { newDrive } from "../../controllers/v2/admin/drive/new.js";
import { updateDriveInfo } from "../../controllers/v2/admin/drive/update.js";
import { removeDrive } from "../../controllers/v2/admin/drive/delete.js";
import { setDefaultDriveController } from "../../controllers/v2/admin/drive/set-default.js";
import { listEndpoints } from "../../controllers/v2/admin/drive-endpoint/list.js";
import { newEndpoint } from "../../controllers/v2/admin/drive-endpoint/new.js";
import { updateEndpointInfo } from "../../controllers/v2/admin/drive-endpoint/update.js";
import { removeEndpoint } from "../../controllers/v2/admin/drive-endpoint/delete.js";
import { adminListIndex } from "../../controllers/v2/admin/file-index/list.js";
import { adminSearchIndex } from "../../controllers/v2/admin/file-index/search.js";
import { adminRefreshDir } from "../../controllers/v2/admin/file-index/refresh-dir.js";
import { adminRefreshDrive } from "../../controllers/v2/admin/file-index/refresh-drive.js";
import { adminRefreshStatus } from "../../controllers/v2/admin/file-index/refresh-status.js";
import { adminIndexStats } from "../../controllers/v2/admin/file-index/stats.js";
import { adminFileProbeSummary } from "../../controllers/v2/admin/file-probe/summary.js";
import { adminFileProbeList } from "../../controllers/v2/admin/file-probe/list.js";
import { adminRefreshFileProbe } from "../../controllers/v2/admin/file-probe/refresh.js";
import {
  getFileProbeAdminSettings,
  updateFileProbeAdminSettings,
} from "../../controllers/v2/admin/file-probe/settings.js";
import { listBangumiCache } from "../../controllers/v2/admin/bangumi-cache/list.js";
import {
  refreshBangumiCacheController,
  refreshExpiredBangumiCacheController,
} from "../../controllers/v2/admin/bangumi-cache/refresh.js";
import {
  getBangumiCacheSettingsController,
  updateBangumiCacheSettingsController,
} from "../../controllers/v2/admin/bangumi-cache/settings.js";
import { getBangumiCacheStatusController } from "../../controllers/v2/admin/bangumi-cache/status.js";
import {
  getBangumiImageSettingsController,
  updateBangumiImageSettingsController,
} from "../../controllers/v2/admin/bangumi-image/settings.js";
import { setEpisodeStart } from "../../controllers/v2/admin/anime/episode-start.js";
import { getEpisodeStart } from "../../controllers/v2/admin/anime/get-episode-start.js";
import { listAnimeAdminController } from "../../controllers/v2/admin/anime/list.js";
import { getAnimesAdminByIdsController } from "../../controllers/v2/admin/anime/by-ids.js";
import { getAnimeAdminController } from "../../controllers/v2/admin/anime/get-anime.js";
import { updateAnimeController } from "../../controllers/v2/admin/anime/update-anime.js";
import { createAnimeController } from "../../controllers/v2/admin/anime/create-anime.js";
import { deleteAnimeController } from "../../controllers/v2/admin/anime/delete-anime.js";
import { restoreAnimeController } from "../../controllers/v2/admin/anime/restore-anime.js";
import { batchRestoreAnimeController } from "../../controllers/v2/admin/anime/batch-restore-anime.js";
import { deriveAnimeController } from "../../controllers/v2/admin/anime/derive-anime.js";
import { listAdminAuditController } from "../../controllers/v2/admin/audit/list.js";
import { adminAnimeLibraryPreview } from "../../controllers/v2/admin/anime/library-preview.js";
import { adminAnimeLibrarySync } from "../../controllers/v2/admin/anime/library-sync.js";
import {
  adminAnimeLibraryRulesGet,
  adminAnimeLibraryRulesUpdate,
} from "../../controllers/v2/admin/anime/library-rules.js";
import {
  adminAnimeLibraryScan,
  adminAnimeLibraryScanStatus,
} from "../../controllers/v2/admin/anime/library-scan.js";
import { getAdminSiteSetting } from "../../controllers/v2/admin/site-setting/get.js";
import {
  getMailSettingsController,
  updateMailSettingsController,
} from "../../controllers/v2/admin/mail/settings.js";
import { testMailController } from "../../controllers/v2/admin/mail/test.js";
import { requireAdmin } from "../../middleware/auth/require-auth.js";

const router = Router();

router.get("/site-setting/get", requireAdmin, getAdminSiteSetting);
router.get("/mail/settings", requireAdmin, getMailSettingsController);
router.post("/mail/settings", requireAdmin, updateMailSettingsController);
router.post("/mail/test", requireAdmin, testMailController);
router.get("/stats", requireAdmin, getAdminStats);
router.get("/presence/summary", requireAdmin, getPresenceSummaryController);
router.get("/presence/users", requireAdmin, getPresenceUsersController);
router.get("/presence/history", requireAdmin, getPresenceHistoryController);
router.get("/invite/all-valid-codes", requireAdmin, getAllValidCodes);
router.post("/invite/delete-codes", requireAdmin, deleteCodes);
router.get("/invite/settings", requireAdmin, getInviteSettingsController);
router.post("/invite/settings", requireAdmin, updateInviteSettingsController);
router.get("/invite/list", requireAdmin, listAdminInviteCodesController);
router.post("/invite/revoke", requireAdmin, revokeInviteCodesController);
router.get("/drive/all", requireAdmin, getAllDrives);
router.post("/drive/new", requireAdmin, newDrive);
router.post("/drive/update", requireAdmin, updateDriveInfo);
router.post("/drive/delete", requireAdmin, removeDrive);
router.post(
  "/drive/set-default",
  requireAdmin,
  setDefaultDriveController
);
router.get("/drive/endpoint/list", requireAdmin, listEndpoints);
router.post("/drive/endpoint/new", requireAdmin, newEndpoint);
router.post("/drive/endpoint/update", requireAdmin, updateEndpointInfo);
router.post("/drive/endpoint/delete", requireAdmin, removeEndpoint);
router.get("/file-index/list", requireAdmin, adminListIndex);
router.get("/file-index/search", requireAdmin, adminSearchIndex);
router.post("/file-index/refresh-dir", requireAdmin, adminRefreshDir);
router.post("/file-index/refresh-drive", requireAdmin, adminRefreshDrive);
router.get("/file-index/refresh-status", requireAdmin, adminRefreshStatus);
router.get("/file-index/stats", requireAdmin, adminIndexStats);
router.get("/file-probe/summary", requireAdmin, adminFileProbeSummary);
router.get("/file-probe/list", requireAdmin, adminFileProbeList);
router.post("/file-probe/refresh", requireAdmin, adminRefreshFileProbe);
router.get("/file-probe/settings", requireAdmin, getFileProbeAdminSettings);
router.post("/file-probe/settings", requireAdmin, updateFileProbeAdminSettings);
router.get(
  "/bangumi-cache/list",
  requireAdmin,
  listBangumiCache
);
router.get("/bangumi-cache/status", requireAdmin, getBangumiCacheStatusController);
router.get("/bangumi-cache/settings", requireAdmin, getBangumiCacheSettingsController);
router.post(
  "/bangumi-cache/settings",
  requireAdmin,
  updateBangumiCacheSettingsController
);
router.post(
  "/bangumi-cache/refresh",
  requireAdmin,
  refreshBangumiCacheController
);
router.post("/bangumi-cache/refresh-expired", requireAdmin, refreshExpiredBangumiCacheController);
router.get(
  "/bangumi-image/settings",
  requireAdmin,
  getBangumiImageSettingsController
);
router.post(
  "/bangumi-image/settings",
  requireAdmin,
  updateBangumiImageSettingsController
);
router.get("/anime/episode-start", requireAdmin, getEpisodeStart);
router.post("/anime/episode-start", requireAdmin, setEpisodeStart);
router.get("/anime/list", requireAdmin, listAnimeAdminController);
router.post("/anime/by-ids", requireAdmin, getAnimesAdminByIdsController);
router.post("/anime/create", requireAdmin, createAnimeController);
router.post("/anime/derive", requireAdmin, deriveAnimeController);
router.post("/anime/delete", requireAdmin, deleteAnimeController);
router.post("/anime/restore", requireAdmin, restoreAnimeController);
router.post("/anime/batch-restore", requireAdmin, batchRestoreAnimeController);
router.get("/anime", requireAdmin, getAnimeAdminController);
router.get("/anime/library/preview", requireAdmin, adminAnimeLibraryPreview);
router.get("/anime/library/rules", requireAdmin, adminAnimeLibraryRulesGet);
router.post("/anime/library/rules", requireAdmin, adminAnimeLibraryRulesUpdate);
router.post("/anime/library/scan", requireAdmin, adminAnimeLibraryScan);
router.get("/anime/library/scan/status", requireAdmin, adminAnimeLibraryScanStatus);
router.post("/anime/library/sync", requireAdmin, adminAnimeLibrarySync);
router.post("/anime/update", requireAdmin, updateAnimeController);
router.get("/danmaku/settings", requireAdmin, getDanmakuSettingsController);
router.post("/danmaku/settings", requireAdmin, updateDanmakuSettingsController);
router.post("/danmaku/test", requireAdmin, testDanmakuSettingsController);
router.get("/audit/list", requireAdmin, listAdminAuditController);

export default router;
