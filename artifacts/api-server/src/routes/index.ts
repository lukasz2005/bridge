import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";
import playersRouter from "./players.js";
import tournamentsRouter from "./tournaments.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(playersRouter);
router.use(tournamentsRouter);

export default router;
