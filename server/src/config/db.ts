import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "../utils/logger";

export const connectDB = async (maxRetries = 5): Promise<boolean> => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await mongoose.connect(env.MONGO_URI, {
        serverSelectionTimeoutMS: 8000,
      });
      logger.info("MongoDB connected");
      return true;
    } catch (error: any) {
      logger.error(
        { attempt, maxRetries, err: error?.message || "MongoDB connection failed" },
        "MongoDB connection attempt failed"
      );
      if (attempt < maxRetries) {
        const delayMs = Math.min(2000 * attempt, 10_000);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  return false;
};
