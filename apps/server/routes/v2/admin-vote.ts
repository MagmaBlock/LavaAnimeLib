import { Router } from "express";
import { listAdminVotes } from "../../controllers/v2/admin/vote/list.js";
import { getAdminVoteDetailController } from "../../controllers/v2/admin/vote/detail.js";
import { saveVotePollController } from "../../controllers/v2/admin/vote/save.js";
import { deleteVotePollController } from "../../controllers/v2/admin/vote/delete.js";
import { importBangumiController } from "../../controllers/v2/admin/vote/import-bangumi.js";
import { addVoteOptionController } from "../../controllers/v2/admin/vote/add-option.js";
import { setOptionVisibilityController } from "../../controllers/v2/admin/vote/option-visibility.js";
import { removeVoteOptionController } from "../../controllers/v2/admin/vote/option-remove.js";
import { createCustomVoteOptionController } from "../../controllers/v2/admin/vote/create-custom.js";
import { updateVoteOptionController } from "../../controllers/v2/admin/vote/update-option.js";
import { requireAdmin } from "../../middleware/auth/require-auth.js";

const router = Router();

router.get("/list", requireAdmin, listAdminVotes);
router.get("/detail", requireAdmin, getAdminVoteDetailController);
router.post("/save", requireAdmin, saveVotePollController);
router.post("/delete", requireAdmin, deleteVotePollController);
router.post("/import-bangumi", requireAdmin, importBangumiController);
router.post("/add-option", requireAdmin, addVoteOptionController);
router.post("/option/visibility", requireAdmin, setOptionVisibilityController);
router.post("/option/remove", requireAdmin, removeVoteOptionController);
router.post("/option/create-custom", requireAdmin, createCustomVoteOptionController);
router.post("/option/update", requireAdmin, updateVoteOptionController);

export default router;
