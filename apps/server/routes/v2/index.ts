import { Router } from "express";
import animeRouter from "./anime.js";
import userRouter from "./user.js";
import searchRouter from "./search.js";
import indexRouter from "./index-router.js";
import homeRouter from "./home.js";
import driveRouter from "./drive.js";
import adminRouter from "./admin.js";
import siteRouter from "./site.js";
import bangumiWikiRouter from "./bangumi-wiki.js";
import presenceRouter from "./presence.js";
import voteRouter from "./vote.js";
import adminVoteRouter from "./admin-vote.js";

const router = Router();

router.use("/v2/anime", animeRouter);
router.use("/v2/user", userRouter);
router.use("/v2/search", searchRouter);
router.use("/v2/index", indexRouter);
router.use("/v2/home", homeRouter);
router.use("/v2/drive", driveRouter);
router.use("/v2/admin/vote", adminVoteRouter);
router.use("/v2/admin", adminRouter);
router.use("/v2/site", siteRouter);
router.use("/v2/bangumi-wiki", bangumiWikiRouter);
router.use("/v2/presence", presenceRouter);
router.use("/v2/vote", voteRouter);

export default router;
