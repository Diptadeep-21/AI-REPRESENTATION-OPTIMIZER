import express from "express";
import { protect } from "../middleware/authMiddleware";
import { simulateQuery, getSimulationHistory } from "../controllers/simulationController";

const router = express.Router();

router.post("/query", protect, simulateQuery);
router.get("/history", protect, getSimulationHistory);

export default router;
