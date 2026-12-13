import { Router } from "express";
import { presenceHeartbeat } from "../../controllers/v2/presence/heartbeat.js";
import { presenceLeave } from "../../controllers/v2/presence/leave.js";

const router = Router();

// 公开接口：带 token 记为登录用户，不带 token 记为游客
router.post("/heartbeat", presenceHeartbeat);
router.post("/leave", presenceLeave);

export default router;
