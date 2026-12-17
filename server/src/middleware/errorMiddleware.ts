import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { logger } from "../utils/logger";

export function requestIdMiddleware(req: any, res: Response, next: NextFunction) {
  const incoming = req.headers["x-request-id"];
  const requestId =
    typeof incoming === "string" && incoming.trim()
      ? incoming.trim()
      : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
}

export const errorHandler = (
  err: any,
  req: any,
  res: Response,
  _next: NextFunction
) => {
  const requestId = req?.requestId;

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      requestId,
    });
  }

  const statusCode = Number(err?.statusCode) || 500;
  const code = err?.code || (statusCode === 404 ? "NOT_FOUND" : "INTERNAL_ERROR");

  logger.error(
    {
      requestId,
      code,
      statusCode,
      err: err?.message || String(err),
    },
    "Request failed"
  );

  res.status(statusCode).json({
    success: false,
    code,
    message: err?.message || "Server Error",
    requestId,
  });
};
