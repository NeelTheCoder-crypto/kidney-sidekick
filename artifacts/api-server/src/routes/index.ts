import { Router, type IRouter } from "express";
import healthRouter from "./health";
import foodRouter from "./food";
import authRouter from "./auth";
import mealsRouter from "./meals";
import logsRouter from "./logs";
import labsRouter from "./labs";
import preferencesRouter from "./preferences";
import recipeRouter from "./recipe";
import aiRouter from "./ai";
import shoppingRouter from "./shopping";
import transcribeRouter from "./transcribe";
import guidanceRouter from "./guidance";
import mealOptimizationRouter from "./meal-optimization";
import mealImagesRouter from "./meal-images";

const router: IRouter = Router();

router.use(healthRouter);
router.use(foodRouter);
router.use(guidanceRouter);
router.use(mealOptimizationRouter);
router.use(authRouter);
router.use(mealImagesRouter);
router.use(mealsRouter);
router.use(logsRouter);
router.use(labsRouter);
router.use(preferencesRouter);
router.use(recipeRouter);
router.use(aiRouter);
router.use(shoppingRouter);
router.use(transcribeRouter);

export default router;
