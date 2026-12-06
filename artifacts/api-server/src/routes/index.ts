import { Router, type IRouter } from "express";
import express from "express";
import path from "node:path";
import healthRouter from "./health";
import discordRouter from "./discord";
import moderationRouter from "../moderation/router";
import storageRouter from "./storage";
import promoRouter from "./promo";

const router: IRouter = Router();

// The deployment also probes the API artifact's base path, not only /api/healthz.
router.get("/", (_req, res) => {
  res.sendStatus(200);
});

const assetsDir = path.join(import.meta.dirname, "..", "assets");
router.use("/assets", express.static(assetsDir, { maxAge: "7d" }));

router.use(healthRouter);
router.use(discordRouter);
router.use("/moderation", moderationRouter);
router.use(storageRouter);
router.use("/promo", promoRouter);

export default router;
