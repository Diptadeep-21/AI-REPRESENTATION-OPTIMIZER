import { Response, NextFunction } from "express";
import { env } from "../config/env";

interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs?: number;
  maxRequests?: number;
  keyPrefix?: string;
} = {}) {
  const windowMs = options.windowMs ?? env.RATE_LIMIT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? env.RATE_LIMIT_MAX_REQUESTS;
  const prefix = options.keyPrefix ?? "global";
  const store = new Map<string, Bucket>();

  return (req: any, res: Response, next: NextFunction) => {
    const identity = req.user?._id?.toString() || req.ip || "anonymous";
    const key = `${prefix}:${identity}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const bucket = store.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.timestamps[0] + windowMs - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        success: false,
        code: "RATE_LIMIT_EXCEEDED",
        message: `Rate limit exceeded (${maxRequests} requests per ${Math.round(windowMs / 1000)}s). Retry after ${retryAfterSec}s.`,
      });
    }

    bucket.timestamps.push(now);
    store.set(key, bucket);
    next();
  };
}
