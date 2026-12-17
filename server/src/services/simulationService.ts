import axios from "axios";
import Analysis from "../models/Analysis";
import Product from "../models/Product";
import Simulation from "../models/Simulation";
import { getCurrentStore } from "../utils/getCurrentStore";
import { fetchStoreCatalog } from "../integrations/shopifyService";
import { normalizeProduct } from "../utils/normalizeProduct";

export const runSimulation = async ({
  userId,
  query,
  product,
  agent = "ChatGPT-style",
  trials = 3,
  competitorUrls = [],
}: {
  userId: string;
  query: string;
  product: string;
  agent?: string;
  trials?: number;
  competitorUrls?: string[];
}) => {
  const store = await getCurrentStore(userId);

  const analysis = await Analysis.findOne({
    productId: product,
    storeId: store._id,
  }).populate("productId");

  if (!analysis) {
    throw new Error("Analysis not found for merchant product");
  }

  // Gather real competitors from the same store catalog
  const catalogCompetitors = await Product.find({
    storeId: store._id,
    _id: { $ne: product },
  })
    .limit(4)
    .lean();

  const competitors: any[] = catalogCompetitors.map((c) => ({
    title: c.title,
    description: c.description,
    price: c.price,
    currency: c.currency || "USD",
    category: c.category,
    tags: c.tags,
    vendor: c.vendor,
    metadata: c.metadata,
  }));

  // Optional user-supplied competitor store URLs (SSRF-safe)
  for (const url of (competitorUrls || []).slice(0, 2)) {
    try {
      const cat = await fetchStoreCatalog(url, undefined, { maxPages: 1, timeoutMs: 6000 });
      if (cat.products.length > 0) {
        competitors.push(normalizeProduct(cat.products[0]));
      }
    } catch {
      // Non-fatal if a competitor URL fails
    }
  }

  const aiUrl = process.env.AI_ENGINE_URL || "http://127.0.0.1:8000";
  let data: any;

  try {
    const response = await axios.post(
      `${aiUrl}/simulate`,
      {
        query,
        agent,
        analysis,
        competitors,
        trials: Math.max(1, Math.min(5, trials)),
      },
      { timeout: 30_000 }
    );
    data = response.data;
  } catch (err: any) {
    // Degraded deterministic fallback if AI engine is unreachable
    const score = analysis.scores?.overallScore ?? 50;
    data = {
      isPersonaSimulation: true,
      personaDisclaimer: `Simulated using prompt-configured '${agent}' — NOT the live commercial AI product.`,
      status: "degraded",
      degradedReason: err?.message || "Simulation engine unreachable",
      query,
      agent,
      product: (analysis.productId as any)?.title || "Product",
      recommended: score >= 70 && competitors.length === 0,
      recommendedCount: 0,
      totalTrials: trials,
      completedTrials: 0,
      failedTrials: trials,
      consistency: "0/0 (degraded)",
      rank: 1,
      rankedAt: 1,
      totalResults: 1 + competitors.length,
      confidenceScore: score,
      visibilityScore: score,
      semanticMatch: score >= 75 ? "HIGH" : score >= 50 ? "MEDIUM" : "LOW",
      llmVisibility: score >= 75 ? "HIGH" : score >= 50 ? "MEDIUM" : "LOW",
      rankingConfidence: score,
      drivingAttributes: [],
      missedAttributes: ["ai_engine_unavailable"],
      rankingReason: `Degraded fallback: AI engine unreachable (${err?.message || "error"}).`,
      reason: `Degraded fallback: AI engine unreachable.`,
      positives: [],
      negatives: [],
      gaps: [],
      competitorsEvaluated: competitors.map((c) => c.title),
      recommendedProducts: [],
    };
  }

  // Persist simulation result
  await Simulation.create({
    storeId: store._id,
    productId: product,
    query,
    agent,
    status: data.status === "degraded" ? "degraded" : "ok",
    isPersonaSimulation: true,
    recommended: Boolean(data.recommended),
    recommendedCount: Number(data.recommendedCount || 0),
    totalTrials: Number(data.totalTrials || trials),
    consistency: String(data.consistency || "0/0"),
    rank: Number(data.rank || 1),
    totalResults: Number(data.totalResults || 1),
    rankingScore: Number(data.confidenceScore || 0),
    drivingAttributes: Array.isArray(data.drivingAttributes) ? data.drivingAttributes : [],
    missedAttributes: Array.isArray(data.missedAttributes) ? data.missedAttributes : [],
    competitorsEvaluated: Array.isArray(data.competitorsEvaluated) ? data.competitorsEvaluated : [],
    reasoning: [String(data.rankingReason || "")],
    recommendedProducts: data.recommended ? [product as any] : [],
  });

  return data;
};
