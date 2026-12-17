import { Response } from "express";
import { asyncHandler } from "../middleware/asyncHandler";
import { runSimulation } from "../services/simulationService";
import Simulation from "../models/Simulation";
import { getCurrentStore } from "../utils/getCurrentStore";

export const simulateQuery = asyncHandler(async (req: any, res: Response) => {
  const { query, product, agent, trials, competitorUrls } = req.body;

  if (!query || typeof query !== "string" || !query.trim()) {
    return res.status(400).json({
      success: false,
      message: "Query is required",
    });
  }

  if (!product) {
    return res.status(400).json({
      success: false,
      message: "Product ID is required",
    });
  }

  const result = await runSimulation({
    userId: req.user._id,
    query: query.trim(),
    product,
    agent: agent || "ChatGPT-style",
    trials: typeof trials === "number" ? trials : 3,
    competitorUrls: Array.isArray(competitorUrls) ? competitorUrls : [],
  });

  res.status(200).json({
    success: true,
    message: "Simulation completed",
    data: result,
  });
});

export const getSimulationHistory = asyncHandler(async (req: any, res: Response) => {
  const store = await getCurrentStore(req.user._id);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const skip = (page - 1) * limit;

  const [history, total] = await Promise.all([
    Simulation.find({ storeId: store._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Simulation.countDocuments({ storeId: store._id }),
  ]);

  res.status(200).json({
    success: true,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    data: history,
  });
});
