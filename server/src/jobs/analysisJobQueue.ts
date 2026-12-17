import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import AnalysisJob from "../models/AnalysisJob";
import Product from "../models/Product";
import { analyzeProduct } from "../services/analysisService";
import { env } from "../config/env";
import { childLogger } from "../utils/logger";
import { metrics } from "../utils/metrics";

// Approximate Groq Llama-3.3-70B pricing per 1M tokens ($0.59 input / $0.79 output)
export function estimateTokenCostUsd(promptTokens: number, completionTokens: number): number {
  return (promptTokens * 0.59 + completionTokens * 0.79) / 1_000_000;
}

class AnalysisJobQueue extends EventEmitter {
  private activeWorkers = 0;
  private pendingJobIds: string[] = [];

  async enqueueStoreAnalysis(opts: {
    userId: string;
    storeId: string;
    idempotencyKey?: string;
    productIds?: string[];
  }) {
    const { userId, storeId, idempotencyKey, productIds } = opts;

    // Idempotency check: return existing queued/running/completed job for same idempotencyKey
    if (idempotencyKey) {
      const existing = await AnalysisJob.findOne({
        storeId,
        idempotencyKey,
      }).lean();
      if (existing) {
        return { job: existing, deduplicated: true };
      }
    }

    // Also avoid duplicate concurrent active jobs for the same store when no key is supplied
    const active = await AnalysisJob.findOne({
      storeId,
      status: { $in: ["queued", "running"] },
    }).lean();
    if (active) {
      return { job: active, deduplicated: true };
    }

    const query: Record<string, any> = { storeId };
    if (productIds && productIds.length > 0) {
      query._id = { $in: productIds };
    }
    const totalProducts = await Product.countDocuments(query);

    const jobId = `job_${crypto.randomUUID()}`;
    const job = await AnalysisJob.create({
      jobId,
      storeId,
      userId,
      idempotencyKey: idempotencyKey || "",
      status: "queued",
      totalProducts,
      processedProducts: 0,
      failedProducts: 0,
      degradedCount: 0,
      completedProductIds: [],
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      estimatedCostUsd: 0,
      budgetCapUsd: env.MAX_COST_USD_PER_JOB,
      budgetExceeded: false,
    });

    this.pendingJobIds.push(jobId);
    this.drain();

    return { job: job.toObject(), deduplicated: false };
  }

  async resumeJob(jobId: string) {
    const job = await AnalysisJob.findOne({ jobId });
    if (!job) return null;
    if (job.status === "completed") return job.toObject();

    job.status = "queued";
    job.budgetExceeded = false;
    await job.save();
    this.pendingJobIds.push(jobId);
    this.drain();
    return job.toObject();
  }

  private drain() {
    while (this.activeWorkers < env.JOB_CONCURRENCY && this.pendingJobIds.length > 0) {
      const nextJobId = this.pendingJobIds.shift()!;
      this.activeWorkers++;
      this.processJob(nextJobId).finally(() => {
        this.activeWorkers--;
        this.drain();
      });
    }
  }

  private emitProgress(jobId: string, payload: Record<string, any>) {
    this.emit(`progress:${jobId}`, payload);
  }

  private async processJob(jobId: string) {
    const log = childLogger({ jobId });
    const startMs = Date.now();
    const job = await AnalysisJob.findOne({ jobId });
    if (!job) return;

    job.status = "running";
    job.startedAt = job.startedAt || new Date();
    await job.save();
    this.emitProgress(jobId, { type: "started", job: job.toObject() });

    try {
      const completedSet = new Set(job.completedProductIds || []);
      const products = await Product.find({ storeId: job.storeId })
        .select("_id")
        .lean();

      const remaining = products.filter((p) => !completedSet.has(p._id.toString()));
      const batchSize = env.LLM_BATCH_SIZE;

      for (let i = 0; i < remaining.length; i += batchSize) {
        const batch = remaining.slice(i, i + batchSize);

        await Promise.all(
          batch.map(async (p) => {
            const pid = p._id.toString();
            const overBudget =
              job.estimatedCostUsd >= job.budgetCapUsd ||
              job.tokenUsage.totalTokens >= env.MAX_TOKENS_PER_JOB;

            if (overBudget && !job.budgetExceeded) {
              job.budgetExceeded = true;
              log.warn(
                {
                  estimatedCostUsd: job.estimatedCostUsd,
                  totalTokens: job.tokenUsage.totalTokens,
                },
                "Job LLM budget exceeded; continuing with deterministic-only fallback"
              );
            }

            try {
              const analysis = await analyzeProduct(job.userId.toString(), pid, {
                jobId,
                skipLlm: overBudget,
                skipLlmReason: overBudget ? "Job token/cost budget exceeded" : undefined,
              });

              const usage = (analysis.aiInsights?.tokenUsage || {}) as Record<string, number>;
              const pTok = Number(usage.promptTokens || 0);
              const cTok = Number(usage.completionTokens || 0);
              const tTok = Number(usage.totalTokens || pTok + cTok);

              job.tokenUsage.promptTokens += pTok;
              job.tokenUsage.completionTokens += cTok;
              job.tokenUsage.totalTokens += tTok;
              job.estimatedCostUsd += estimateTokenCostUsd(pTok, cTok);

              if (analysis.status === "degraded") {
                job.degradedCount += 1;
              }
              job.completedProductIds.push(pid);
              job.processedProducts += 1;
            } catch (err: any) {
              job.failedProducts += 1;
              log.error({ productId: pid, err: err?.message }, "Product analysis failed in job");
            }
          })
        );

        await job.save();
        this.emitProgress(jobId, {
          type: "progress",
          jobId,
          status: job.status,
          processedProducts: job.processedProducts,
          totalProducts: job.totalProducts,
          failedProducts: job.failedProducts,
          degradedCount: job.degradedCount,
          estimatedCostUsd: Number(job.estimatedCostUsd.toFixed(6)),
          budgetExceeded: job.budgetExceeded,
        });
      }

      job.status = job.budgetExceeded ? "budget_exceeded" : "completed";
      job.finishedAt = new Date();
      await job.save();

      metrics.recordJobDuration(Date.now() - startMs);
      this.emitProgress(jobId, { type: "completed", job: job.toObject() });
      log.info(
        {
          status: job.status,
          processedProducts: job.processedProducts,
          durationMs: Date.now() - startMs,
        },
        "Analysis job finished"
      );
    } catch (err: any) {
      job.status = "failed";
      job.errorMessage = err?.message || "Job failed";
      job.finishedAt = new Date();
      await job.save();
      this.emitProgress(jobId, { type: "failed", error: job.errorMessage, job: job.toObject() });
      log.error({ err: err?.message }, "Analysis job crashed");
    }
  }
}

export const analysisJobQueue = new AnalysisJobQueue();
