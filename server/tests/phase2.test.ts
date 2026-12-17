import { describe, it, expect, beforeEach } from "vitest";
import { loadEnv } from "../src/config/env";
import { metrics } from "../src/utils/metrics";
import { createRateLimiter } from "../src/middleware/rateLimitMiddleware";
import { estimateTokenCostUsd } from "../src/jobs/analysisJobQueue";
import { AppError } from "../src/utils/errors";
import { createApp } from "../src/app";

describe("Phase 2: Env Config, Metrics & Typed Errors", () => {
  beforeEach(() => {
    metrics.reset();
  });

  it("validates env vars with safe defaults and rejects invalid values", () => {
    const valid = loadEnv({ PORT: "5001", JOB_CONCURRENCY: "4" });
    expect(valid.PORT).toBe(5001);
    expect(valid.JOB_CONCURRENCY).toBe(4);
    expect(() => loadEnv({ AI_ENGINE_URL: "not-a-url" })).toThrow();
  });

  it("tracks LLM failure rate, cache hit rate, and job duration", () => {
    metrics.recordLlmCall({ failed: false, cacheHit: true });
    metrics.recordLlmCall({ failed: false, cacheHit: false, tokens: 500, costUsd: 0.001 });
    metrics.recordLlmCall({ failed: true, cacheHit: false, tokens: 100, costUsd: 0.0002 });
    metrics.recordJobDuration(1200);

    const snap = metrics.snapshot();
    expect(snap.cacheHits).toBe(1);
    expect(snap.cacheMisses).toBe(2);
    expect(snap.llmCalls).toBe(2);
    expect(snap.llmFailures).toBe(1);
    expect(snap.llmFailureRate).toBe(0.5);
    expect(snap.avgJobDurationMs).toBe(1200);
    expect(snap.totalTokens).toBe(600);
  });

  it("estimates token cost accurately", () => {
    const cost = estimateTokenCostUsd(1_000_000, 1_000_000);
    expect(cost).toBeCloseTo(1.38, 4);
  });

  it("creates typed AppError instances", () => {
    const err = new AppError("Budget hit", "BUDGET_EXCEEDED", 429);
    expect(err.code).toBe("BUDGET_EXCEEDED");
    expect(err.statusCode).toBe(429);
  });
});

describe("Phase 2: Rate Limiter & Express App Endpoints", () => {
  it("enforces per-user rate limit with 429 and Retry-After", () => {
    const limiter = createRateLimiter({ windowMs: 10_000, maxRequests: 2, keyPrefix: "test" });
    let nextCalls = 0;
    const req: any = { user: { _id: "u1" }, ip: "1.2.3.4" };
    const headers: Record<string, string> = {};
    let statusCode = 200;
    let body: any = null;
    const res: any = {
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
      status: (s: number) => {
        statusCode = s;
        return res;
      },
      json: (b: any) => {
        body = b;
        return res;
      },
    };

    limiter(req, res, () => nextCalls++);
    limiter(req, res, () => nextCalls++);
    limiter(req, res, () => nextCalls++);

    expect(nextCalls).toBe(2);
    expect(statusCode).toBe(429);
    expect(body.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(Number(headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });

  it("exposes /metrics and /health with security headers and X-Request-Id", async () => {
    const app = createApp();
    const server = app.listen(0);
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const mRes = await fetch(`${baseUrl}/metrics`);
      expect(mRes.status).toBe(200);
      expect(mRes.headers.get("x-request-id")).toBeTruthy();
      expect(mRes.headers.get("x-content-type-options")).toBe("nosniff");
      const mJson = (await mRes.json()) as any;
      expect(mJson.success).toBe(true);
      expect(mJson.data).toHaveProperty("llmFailureRate");

      const hRes = await fetch(`${baseUrl}/health`);
      expect([200, 503]).toContain(hRes.status);
      const hJson = (await hRes.json()) as any;
      expect(hJson.dependencies).toHaveProperty("mongodb");
      expect(hJson.dependencies).toHaveProperty("aiEngine");
    } finally {
      server.close();
    }
  });
});
