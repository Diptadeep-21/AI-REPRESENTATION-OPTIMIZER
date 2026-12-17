import pino from "pino";
import { env } from "../config/env";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  base: { service: "agentlens-server" },
  timestamp: pino.stdTimeFunctions.isoTime,
});

export function childLogger(context: { requestId?: string; jobId?: string; storeId?: string }) {
  return logger.child(context);
}
