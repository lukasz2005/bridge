import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";
import playersRouter from "./players.js";
import tournamentsRouter from "./tournaments.js";
import resultsRouter from "./results.js";
import standingsRouter from "./standings.js";
import analyticsRouter from "./analytics.js";
import duplicateRouter from "./duplicate.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(playersRouter);
router.use(duplicateRouter);
router.use(tournamentsRouter);
router.use(resultsRouter);
router.use(standingsRouter);
router.use(analyticsRouter);

export default router;
