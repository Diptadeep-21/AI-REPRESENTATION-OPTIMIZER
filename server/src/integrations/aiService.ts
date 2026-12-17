import crypto from "node:crypto";
import axios from "axios";
import { AiInsightsResponse, AiInsightsResponseSchema } from "../schemas/aiSchemas";
import { verifyClaimsAgainstProduct } from "../analysis/hallucinationGuard";
import LlmCache from "../models/LlmCache";
import { metrics } from "../utils/metrics";
import { env } from "../config/env";

export const PROMPT_VERSION = "v1.0.0";
export const DEFAULT_LLM_MODEL = process.env.LLM_MODEL || "llama-3.3-70b-versatile";

export function buildLlmCacheKey(
  product: Record<string, any>,
  promptVersion = PROMPT_VERSION,
  model = DEFAULT_LLM_MODEL
): string {
  const canonicalProduct = JSON.stringify({
    title: product.title || "",
    description: product.description || "",
    price: product.price || 0,
    tags: Array.isArray(product.tags) ? [...product.tags].sort() : [],
    category: product.category || "",
    vendor: product.vendor || "",
    metadata: product.metadata || {},
  });
  return crypto
    .createHash("sha256")
    .update(`${canonicalProduct}|${promptVersion}|${model}`)
    .digest("hex");
}

export function buildDeterministicFallback(
  product: Record<string, any>,
  scores: Record<string, any>,
  issues: string[],
  reason: string
): AiInsightsResponse {
  const overall = Number(scores?.overallScore ?? 0);
  const priority = overall < 65 ? "HIGH" : overall < 85 ? "MEDIUM" : "LOW";
  return {
    status: "degraded",
    degradedReason: reason,
    promptVersion: PROMPT_VERSION,
    model: DEFAULT_LLM_MODEL,
    summary: `Deterministic-only evaluation (AI evaluator unavailable: ${reason}). Score: ${overall}/100 with ${issues.length} issue(s).`,
    visibilityPrediction: {
      chatgpt_persona: overall >= 80 ? "High" : overall >= 55 ? "Medium" : "Low",
      perplexity_persona: overall >= 80 ? "High" : overall >= 55 ? "Medium" : "Low",
      claude_persona: overall >= 80 ? "High" : overall >= 55 ? "Medium" : "Low",
    },
    optimizedTitle: String(product?.title || "Untitled Product"),
    optimizedDescription: String(product?.description || ""),
    semanticGaps: [],
    improvementPriority: priority,
    claims: [],
    hallucinationFlags: 0,
    tokenUsage: {},
  };
}

export const analyzeWithAI = async (
  payload: {
    product: Record<string, any>;
    scores: Record<string, any>;
    issues: string[];
    recommendations: string[];
  },
  options: { bypassCache?: boolean } = {}
): Promise<AiInsightsResponse & { cacheHit?: boolean }> => {
  const cacheKey = buildLlmCacheKey(payload.product);

  if (!options.bypassCache) {
    try {
      const cached = await LlmCache.findOne({ cacheKey }).lean();
      if (cached?.response) {
        const parsed = AiInsightsResponseSchema.safeParse(cached.response);
        if (parsed.success && parsed.data.status === "ok") {
          metrics.recordLlmCall({ failed: false, cacheHit: true });
          return { ...parsed.data, cacheHit: true };
        }
      }
    } catch {
      // Cache lookup failure is non-fatal
    }
  }

  const aiUrl = env.AI_ENGINE_URL;

  try {
    const response = await axios.post(`${aiUrl}/analyze`, payload, {
      timeout: 20_000,
    });

    const parsed = AiInsightsResponseSchema.safeParse(response.data);
    if (!parsed.success) {
      metrics.recordLlmCall({ failed: true, cacheHit: false });
      return buildDeterministicFallback(
        payload.product,
        payload.scores,
        payload.issues,
        `Invalid AI engine response schema: ${parsed.error.message}`
      );
    }

    const data = parsed.data;
    const { verifiedClaims, hallucinationFlags } = verifyClaimsAgainstProduct(
      data.claims,
      payload.product
    );

    const validated: AiInsightsResponse = {
      ...data,
      claims: verifiedClaims,
      hallucinationFlags,
    };

    const totalTokens = Number(validated.tokenUsage?.totalTokens || 0);
    metrics.recordLlmCall({
      failed: validated.status === "degraded",
      cacheHit: false,
      tokens: totalTokens,
    });

    if (validated.status === "ok") {
      try {
        await LlmCache.findOneAndUpdate(
          { cacheKey },
          {
            cacheKey,
            promptVersion: validated.promptVersion,
            model: validated.model,
            response: validated,
          },
          { upsert: true, new: true }
        );
      } catch {
        // Cache write failure is non-fatal
      }
    }

    return { ...validated, cacheHit: false };
  } catch (err: any) {
    return buildDeterministicFallback(
      payload.product,
      payload.scores,
      payload.issues,
      err?.message || "AI engine request failed"
    );
  }
};
