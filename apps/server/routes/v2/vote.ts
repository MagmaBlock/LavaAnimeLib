import { Router } from "express";
import { getActiveVote } from "../../controllers/v2/vote/active.js";
import { listVotes } from "../../controllers/v2/vote/list.js";
import { getVoteDetail } from "../../controllers/v2/vote/detail.js";
import { submitVoteController } from "../../controllers/v2/vote/submit.js";
import { requireLogin } from "../../middleware/auth/require-auth.js";

const router = Router();

router.get("/active", getActiveVote);
router.get("/list", listVotes);
router.get("/detail", getVoteDetail);
router.post("/submit", requireLogin, submitVoteController);

export default router;
