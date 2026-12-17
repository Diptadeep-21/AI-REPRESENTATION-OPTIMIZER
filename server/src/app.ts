import express from "express";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";
import axios from "axios";

import { env } from "./config/env";
import { connectDB } from "./config/db";
import { logger } from "./utils/logger";
import { metrics } from "./utils/metrics";
import { errorHandler, requestIdMiddleware } from "./middleware/errorMiddleware";
import { createRateLimiter } from "./middleware/rateLimitMiddleware";
import { protect } from "./middleware/authMiddleware";
import { enqueueAnalysisJob } from "./controllers/analysisController";

import productRoutes from "./routes/productRoutes";
import storeRoutes from "./routes/storeRoutes";
import dashboardRoutes from "./routes/dashboardRoutes";
import ingestionRoutes from "./routes/ingestionRoutes";
import analysisRoutes from "./routes/analysisRoutes";
import simulationRoutes from "./routes/simulationRoutes";
import reportRoutes from "./routes/reportRoutes";
import authRoutes from "./routes/authRoutes";
import demoRoutes from "./routes/demoRoutes";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: "256kb" }));

  const allowedOrigins = env.CORS_ORIGINS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-Request-Id"],
    })
  );

  app.use("/api", createRateLimiter({ keyPrefix: "api" }));

  app.get("/health", async (_req, res) => {
    const mongoReady = mongoose.connection.readyState === 1;
    let aiEngineReady = false;
    try {
      const aiRes = await axios.get(`${env.AI_ENGINE_URL}/`, { timeout: 2000 });
      aiEngineReady = aiRes.status === 200;
    } catch {
      aiEngineReady = false;
    }

    const status = mongoReady ? 200 : 503;
    res.status(status).json({
      success: mongoReady,
      message: mongoReady ? "Server healthy" : "Database disconnected",
      dependencies: {
        mongodb: mongoReady ? "up" : "down",
        aiEngine: aiEngineReady ? "up" : "down",
      },
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.get("/metrics", (_req, res) => {
    res.status(200).json({
      success: true,
      data: metrics.snapshot(),
    });
  });

  app.post("/api/analyze", protect, enqueueAnalysisJob);

  app.use("/api/products", productRoutes);
  app.use("/api/stores", storeRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/simulation", simulationRoutes);
  app.use("/api/ingestion", ingestionRoutes);
  app.use("/api/analysis", analysisRoutes);
  app.use("/api/reports", reportRoutes);
  app.use("/api/demo", demoRoutes);
  app.use("/api/auth", authRoutes);

  app.use(errorHandler);
  return app;
}

if (require.main === module) {
  const app = createApp();
  app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, "Server listening");
    connectDB().then((connected) => {
      if (!connected) {
        logger.error("Server running in degraded state: MongoDB unavailable");
      }
    });
  });
}

export default createApp;
