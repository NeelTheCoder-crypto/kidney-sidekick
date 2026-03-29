import { Router, type IRouter } from "express";
import healthRouter from "./health";
import foodRouter from "./food";
import authRouter from "./auth";
import mealsRouter from "./meals";
import logsRouter from "./logs";
import labsRouter from "./labs";
import preferencesRouter from "./preferences";

const router: IRouter = Router();

router.use(healthRouter);
router.use(foodRouter);
router.use(authRouter);
router.use(mealsRouter);
router.use(logsRouter);
router.use(labsRouter);
router.use(preferencesRouter);

export default router;
