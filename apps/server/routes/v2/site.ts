import { Router } from "express";
import { getSiteSetting, setSiteSetting } from "../../controllers/v2/site/setting.js";
import { requireAdmin } from "../../middleware/auth/require-auth.js";
import { getMailStatusController } from "../../controllers/v2/site/mail-status.js";

const router = Router();

router.get("/setting/get", getSiteSetting);
router.get("/mail/status", getMailStatusController);
router.post("/setting/set", requireAdmin, setSiteSetting);

export default router;
