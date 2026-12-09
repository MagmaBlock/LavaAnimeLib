import { Router } from "express";
import { getSiteSetting, setSiteSetting } from "../../controllers/v2/site/setting.js";
import { requireAdmin } from "../../middleware/auth/require-auth.js";

const router = Router();

router.get("/setting/get", getSiteSetting);
router.post("/setting/set", requireAdmin, setSiteSetting);

export default router;
